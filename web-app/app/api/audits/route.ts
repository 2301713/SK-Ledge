import { createHash, randomUUID } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import {
  createClient,
  type SupabaseClient,
  type User,
} from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import {
  auditEvidenceWriteError,
  COA_AUDIT_SUPPORT_KIND,
  COA_AUDIT_SUPPORT_VIEW_ROLES,
} from "@/lib/auditEvidence";
import {
  AUDIT_COMPLIANCE_LABELS,
  normalizeFindings,
  validateAuditReview,
  type AuditStatus,
} from "@/lib/audits";
import {
  RECEIPT_BUCKET,
  RECEIPT_MAX_BYTES,
  RECEIPT_MAX_FILES,
  RECEIPT_MIME_TYPES,
  sanitizeReceiptFileName,
  validateReceiptFile,
} from "@/lib/receipts";

export const runtime = "nodejs";

const AUDIT_ROLES = new Set(["COA"]);
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const errorResponse = (error: string, status: number) =>
  NextResponse.json({ error }, { status });

let bucketReady: Promise<void> | null = null;

async function ensureReceiptBucket(admin: SupabaseClient): Promise<void> {
  if (!bucketReady) {
    bucketReady = (async () => {
      const { data: bucket } = await admin.storage.getBucket(RECEIPT_BUCKET);
      if (bucket) return;

      const { error } = await admin.storage.createBucket(RECEIPT_BUCKET, {
        public: false,
        fileSizeLimit: RECEIPT_MAX_BYTES,
        allowedMimeTypes: [...RECEIPT_MIME_TYPES],
      });

      if (error) {
        throw new Error(`Failed to create ${RECEIPT_BUCKET}: ${error.message}`);
      }
    })().catch((error) => {
      bucketReady = null;
      throw error;
    });
  }

  return bucketReady;
}

async function cleanupUploadedFiles(
  admin: SupabaseClient,
  paths: string[],
): Promise<boolean> {
  if (paths.length === 0) return true;

  const { error } = await admin.storage.from(RECEIPT_BUCKET).remove(paths);
  if (error) {
    console.error("Failed to clean up audit review documents.", {
      message: error.message,
    });
    return false;
  }
  return true;
}

const readFormField = (value: FormDataEntryValue | null) =>
  typeof value === "string" ? value : "";

async function handleMultipartReview(
  req: NextRequest,
  user: User,
  admin: SupabaseClient,
): Promise<NextResponse> {
  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return errorResponse("Request body must be multipart form data.", 400);
  }

  const expenseId = readFormField(formData.get("expense_id"));
  if (!UUID_RE.test(expenseId)) {
    return errorResponse("Invalid expense reference.", 400);
  }

  const rawStatus = readFormField(formData.get("status"));
  const rawFindings = readFormField(formData.get("findings"));
  const validationError = validateAuditReview(rawStatus, rawFindings);
  if (validationError) {
    return errorResponse(validationError, 400);
  }

  const status = rawStatus as AuditStatus;
  const findings = normalizeFindings(rawFindings);

  const { data: expense, error: expenseError } = await admin
    .from("expenses")
    .select("id, voided")
    .eq("id", expenseId)
    .maybeSingle();

  if (expenseError) {
    console.error("Failed to load expense for audit.", {
      code: expenseError.code,
    });
    return errorResponse("Failed to load the voucher.", 500);
  }

  if (!expense) {
    return errorResponse("Voucher not found.", 404);
  }

  if (expense.voided) {
    return errorResponse("Voided vouchers cannot be audited.", 409);
  }

  const incoming = formData
    .getAll("files")
    .filter((entry): entry is File => entry instanceof File)
    .filter((file) => file.name.length > 0 || file.size > 0);

  if (incoming.length === 0) {
    return errorResponse("Attach at least one supporting document.", 400);
  }
  if (incoming.length > RECEIPT_MAX_FILES) {
    return errorResponse(
      `You can attach up to ${RECEIPT_MAX_FILES} supporting documents.`,
      400,
    );
  }

  for (const file of incoming) {
    const fileError = validateReceiptFile(file);
    if (fileError) return errorResponse(fileError, 400);
  }

  try {
    await ensureReceiptBucket(admin);
  } catch (bucketError) {
    console.error("Failed to prepare private storage for audit review documents.", {
      message:
        bucketError instanceof Error
          ? bucketError.message
          : "UnknownError",
    });
    return errorResponse(
      "Failed to prepare private document storage. Try again.",
      500,
    );
  }

  const uploadedPaths: string[] = [];
  const documents: {
    storagePath: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    sha256: string;
  }[] = [];

  for (const file of incoming) {
    const bytes = Buffer.from(await file.arrayBuffer());
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const storagePath = `${user.id}/${randomUUID()}-${sanitizeReceiptFileName(
      file.name,
    )}`;

    const { error: uploadError } = await admin.storage
      .from(RECEIPT_BUCKET)
      .upload(storagePath, bytes, {
        contentType: file.type,
        upsert: false,
      });

    if (uploadError) {
      console.error("Failed to upload audit review document.", {
        message: uploadError.message,
      });
      const cleaned = await cleanupUploadedFiles(admin, uploadedPaths);
      return NextResponse.json(
        {
          error: cleaned
            ? "Failed to upload a supporting document. No audit review was saved."
            : "Failed to upload a supporting document. No audit review was saved, but an uploaded file could not be cleaned up; contact an administrator.",
          cleanup: cleaned ? "completed" : "failed",
        },
        { status: 500 },
      );
    }

    uploadedPaths.push(storagePath);
    documents.push({
      storagePath,
      fileName: file.name.slice(0, 200),
      mimeType: file.type,
      sizeBytes: file.size,
      sha256,
    });
  }

  const { data: saved, error: saveError } = await admin.rpc(
    "attach_coa_audit_review",
    {
      p_expense_id: expenseId,
      p_reviewed_by: user.id,
      p_status: status,
      p_findings: findings,
      p_storage_paths: documents.map((document) => document.storagePath),
      p_file_names: documents.map((document) => document.fileName),
      p_mime_types: documents.map((document) => document.mimeType),
      p_size_bytes: documents.map((document) => document.sizeBytes),
      p_sha256: documents.map((document) => document.sha256),
    },
  );

  if (saveError || !saved) {
    if (saveError) {
      console.error("Failed to save audit review with documents.", {
        code: saveError.code,
      });
    }

    const cleaned = await cleanupUploadedFiles(admin, uploadedPaths);
    const mapped = saveError
      ? auditEvidenceWriteError(saveError)
      : { error: "Failed to record the audit review.", status: 500 };

    if (!cleaned) {
      return NextResponse.json(
        {
          error: `${mapped.error} The uploaded supporting documents could not be cleaned up; contact an administrator.`,
          cleanup: "failed",
        },
        { status: 500 },
      );
    }

    return NextResponse.json(
      { error: mapped.error, cleanup: "completed" },
      { status: mapped.status },
    );
  }

  const result = saved as {
    audit?: Record<string, unknown>;
    documents?: Record<string, unknown>[];
  };
  const audit = result.audit ?? {};

  // Keep the voucher's off-chain compliance label aligned with the latest
  // review. The audit row itself is the authoritative history.
  const { error: updateError } = await admin
    .from("expenses")
    .update({ compliance_status: AUDIT_COMPLIANCE_LABELS[status] })
    .eq("id", expenseId);

  if (updateError) {
    console.error("Failed to update expense compliance status.", {
      code: updateError.code,
    });
  }

  return NextResponse.json(
    {
      data: {
        id: audit.id,
        expenseId: audit.expense_id ?? expenseId,
        reviewedBy: audit.reviewed_by ?? user.id,
        status: audit.status ?? status,
        findings: audit.findings ?? findings,
        createdAt: audit.created_at,
        documents: Array.isArray(result.documents) ? result.documents : [],
      },
    },
    { status: 201 },
  );
}

type AuthContext =
  | { error: NextResponse }
  | { user: User; admin: SupabaseClient };

async function getAuthenticatedUser(): Promise<AuthContext> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    return { error: errorResponse("Server configuration error.", 500) };
  }

  const cookieStore = await cookies();
  const supabaseAuth = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (cookiesToSet) => {
        cookiesToSet.forEach(({ name, value, options }) =>
          cookieStore.set(name, value, options),
        );
      },
    },
  });

  const {
    data: { user },
    error: authError,
  } = await supabaseAuth.auth.getUser();

  if (authError || !user) {
    return {
      error: errorResponse(
        "Unauthenticated. Valid session cookie required.",
        401,
      ),
    };
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });

  return { user, admin };
}

export async function POST(req: NextRequest) {
  try {
    const context = await getAuthenticatedUser();
    if ("error" in context) return context.error;

    const { user, admin } = context;

    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("role_type, approval_status")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError) {
      console.error("Failed to load audit reviewer profile.", {
        code: profileError.code,
      });
      return errorResponse("Failed to verify audit permissions.", 500);
    }

    if (!profile || !AUDIT_ROLES.has(profile.role_type)) {
      return errorResponse(
        "Forbidden. Only COA auditors may record audit findings.",
        403,
      );
    }

    if (profile.approval_status !== "approved") {
      return errorResponse(
        "Forbidden. Your account must be approved before auditing vouchers.",
        403,
      );
    }

    const contentType = req.headers.get("content-type") ?? "";
    if (contentType.toLowerCase().includes("multipart/form-data")) {
      return await handleMultipartReview(req, user, admin);
    }

    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return errorResponse("Request body must be valid JSON.", 400);
    }

    const expenseId = String(body.expense_id ?? "");
    if (!UUID_RE.test(expenseId)) {
      return errorResponse("Invalid expense reference.", 400);
    }

    const validationError = validateAuditReview(body.status, body.findings);
    if (validationError) {
      return errorResponse(validationError, 400);
    }

    const status = body.status as AuditStatus;
    const findings = normalizeFindings(body.findings);

    const { data: expense, error: expenseError } = await admin
      .from("expenses")
      .select("id, voided")
      .eq("id", expenseId)
      .maybeSingle();

    if (expenseError) {
      console.error("Failed to load expense for audit.", {
        code: expenseError.code,
      });
      return errorResponse("Failed to load the voucher.", 500);
    }

    if (!expense) {
      return errorResponse("Voucher not found.", 404);
    }

    if (expense.voided) {
      return errorResponse("Voided vouchers cannot be audited.", 409);
    }

    const { data: audit, error: insertError } = await admin
      .from("expense_audits")
      .insert({
        expense_id: expenseId,
        reviewed_by: user.id,
        status,
        findings,
      })
      .select("id, expense_id, reviewed_by, status, findings, created_at")
      .single();

    if (insertError) {
      console.error("Failed to record audit findings.", {
        code: insertError.code,
      });
      return errorResponse("Failed to record the audit review.", 500);
    }

    // Keep the voucher's off-chain compliance label aligned with the latest
    // review. The audit row itself is the authoritative history.
    const { error: updateError } = await admin
      .from("expenses")
      .update({ compliance_status: AUDIT_COMPLIANCE_LABELS[status] })
      .eq("id", expenseId);

    if (updateError) {
      console.error("Failed to update expense compliance status.", {
        code: updateError.code,
      });
    }

    return NextResponse.json(
      {
        data: {
          id: audit.id,
          expenseId: audit.expense_id,
          reviewedBy: audit.reviewed_by,
          status: audit.status,
          findings: audit.findings,
          createdAt: audit.created_at,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("Unexpected audit submission failure.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return errorResponse("Internal server error.", 500);
  }
}

export async function GET(req: NextRequest) {
  try {
    const context = await getAuthenticatedUser();
    if ("error" in context) return context.error;

    const { user, admin } = context;

    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("role_type, approval_status")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError) {
      console.error("Failed to load audit viewer profile.", {
        code: profileError.code,
      });
      return errorResponse("Failed to verify audit permissions.", 500);
    }

    if (
      !profile ||
      profile.approval_status !== "approved" ||
      !(COA_AUDIT_SUPPORT_VIEW_ROLES as readonly string[]).includes(
        profile.role_type ?? "",
      )
    ) {
      return errorResponse(
        "Forbidden. Only approved COA or Admin users may view audit review documents.",
        403,
      );
    }

    const reviewId = req.nextUrl.searchParams.get("review_id")?.trim() ?? "";
    if (!UUID_RE.test(reviewId)) {
      return errorResponse("Invalid audit review reference.", 400);
    }

    const { data: review, error: reviewError } = await admin
      .from("expense_audits")
      .select("id, expense_id, reviewed_by, status, findings, created_at")
      .eq("id", reviewId)
      .maybeSingle();

    if (reviewError) {
      console.error("Failed to load audit review.", {
        code: reviewError.code,
      });
      return errorResponse("Failed to load the audit review.", 500);
    }

    if (!review) {
      return errorResponse("Audit review not found.", 404);
    }

    const { data: documents, error: documentsError } = await admin
      .from("documents")
      .select(
        "id, document_kind, expense_audit_id, expense_id, file_name, mime_type, size_bytes, sha256, created_at",
      )
      .eq("expense_audit_id", reviewId)
      .eq("document_kind", COA_AUDIT_SUPPORT_KIND)
      .order("created_at", { ascending: true });

    if (documentsError) {
      console.error("Failed to load audit review documents.", {
        code: documentsError.code,
      });
      return errorResponse("Failed to load the audit review documents.", 500);
    }

    return NextResponse.json({
      data: {
        review,
        documents: documents ?? [],
      },
    });
  } catch (error) {
    console.error("Unexpected audit review lookup failure.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return errorResponse("Internal server error.", 500);
  }
}
