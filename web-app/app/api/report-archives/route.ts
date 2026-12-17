import { createHash, randomUUID } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import {
  createClient,
  type SupabaseClient,
  type User,
} from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { canonicalizeBarangay } from "@/lib/batangasBarangays";
import {
  RECORD_TABLES,
  RECORD_TYPES,
  type LedgerRecord,
  type RecordType,
} from "@/lib/records";
import {
  GENERATED_REPORT_DOCUMENT_KIND,
  hasPdfSignature,
  isRealIsoDate,
  isReportKind,
  REPORT_ARCHIVE_BARANGAY_ROLES,
  REPORT_ARCHIVE_MAX_LINKS,
  REPORT_ARCHIVE_OVERSIGHT_ROLES,
  REPORT_ARCHIVE_VIEW_ROLES,
  REPORT_ARCHIVE_WRITE_ROLES,
  reportArchiveWriteError,
  validateReportArchivePdf,
  validateReportArchivePeriod,
} from "@/lib/reportArchive";
import type { ReportKind } from "@/lib/reports";
import {
  RECEIPT_BUCKET,
  RECEIPT_MAX_BYTES,
  RECEIPT_MIME_TYPES,
  sanitizeReceiptFileName,
} from "@/lib/receipts";

export const runtime = "nodejs";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_SOURCE_RECORDS = 500;
const ARCHIVE_LIST_LIMIT = 100;

type SourceRecord = LedgerRecord & { record_type: RecordType };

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

async function cleanupUploadedFile(
  admin: SupabaseClient,
  path: string,
): Promise<boolean> {
  const { error } = await admin.storage.from(RECEIPT_BUCKET).remove([path]);
  if (error) {
    console.error("Failed to clean up archived report PDF.", {
      message: error.message,
    });
    return false;
  }
  return true;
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

const readFormField = (value: FormDataEntryValue | null) =>
  typeof value === "string" ? value : "";

function parseFormList(formData: FormData, field: string): string[] {
  const result: string[] = [];
  for (const value of formData.getAll(field)) {
    if (typeof value !== "string") continue;
    for (const part of value.split(",")) {
      const trimmed = part.trim();
      if (trimmed) result.push(trimmed);
    }
  }
  return [...new Set(result)];
}

/**
 * Load the same ledger records the report page uses: barangay-scoped,
 * active-contract rows in the selected Manila calendar period, newest first,
 * capped at 500 total.
 */
async function loadReportSourceRecords(
  admin: SupabaseClient,
  barangay: string,
  periodStart: string,
  periodEnd: string,
): Promise<{ error: true } | { records: SourceRecord[] }> {
  const activeContractAddress =
    process.env.NEXT_PUBLIC_CONTRACT_ADDRESS?.trim();

  const results = await Promise.all(
    RECORD_TYPES.map(async (recordType) => {
      let query = admin.from(RECORD_TABLES[recordType]).select("*");

      if (activeContractAddress) {
        query = query.eq("contract_address", activeContractAddress);
      }

      query = query
        .eq("barangay", barangay)
        .gte("created_at", `${periodStart}T00:00:00+08:00`)
        .lte("created_at", `${periodEnd}T23:59:59.999+08:00`)
        .order("created_at", { ascending: false })
        .limit(MAX_SOURCE_RECORDS);

      const { data, error } = await query;
      if (error) {
        console.error("Failed to read report source records.", {
          table: RECORD_TABLES[recordType],
          code: error.code,
        });
        return null;
      }

      return (data ?? []).map(
        (row) =>
          ({
            ...(row as Record<string, unknown>),
            record_type: recordType,
          }) as SourceRecord,
      );
    }),
  );

  if (results.some((result) => result === null)) {
    return { error: true };
  }

  const records = (results as SourceRecord[][])
    .flat()
    .sort((a, b) => {
      const aTime = a.created_at ? Date.parse(String(a.created_at)) : 0;
      const bTime = b.created_at ? Date.parse(String(b.created_at)) : 0;
      return bTime - aTime;
    })
    .slice(0, MAX_SOURCE_RECORDS);

  return { records };
}

async function validateArchiveLinks(
  admin: SupabaseClient,
  officialBarangay: string,
  reportKind: ReportKind,
  periodStart: string,
  periodEnd: string,
  projectIds: number[],
  expenseIds: string[],
): Promise<{ error: NextResponse } | null> {
  if (projectIds.length === 0 && expenseIds.length === 0) return null;

  const source = await loadReportSourceRecords(
    admin,
    officialBarangay,
    periodStart,
    periodEnd,
  );
  if ("error" in source) {
    return {
      error: errorResponse(
        "Failed to verify the report's source records. Try again.",
        500,
      ),
    };
  }

  const sourceExpenseIds = new Set<string>();
  const sourceProjectIds = new Set<string>();

  for (const record of source.records) {
    if (
      record.record_type === "expense" &&
      typeof record.id === "string"
    ) {
      sourceExpenseIds.add(record.id);
    }

    const shouldCollectProject =
      record.record_type === "expense" ||
      (reportKind === "financial-summary" && record.record_type === "award");

    if (
      shouldCollectProject &&
      record.project_id !== null &&
      record.project_id !== undefined &&
      String(record.project_id).trim() !== ""
    ) {
      sourceProjectIds.add(String(record.project_id));
    }
  }

  for (const expenseId of expenseIds) {
    if (sourceExpenseIds.has(expenseId)) continue;

    const { data: expense, error } = await admin
      .from("expenses")
      .select("id, barangay")
      .eq("id", expenseId)
      .maybeSingle();

    if (error) {
      console.error("Failed to verify a linked expense.", {
        code: error.code,
      });
      return {
        error: errorResponse("Failed to verify the linked expense.", 500),
      };
    }

    if (!expense) {
      return { error: errorResponse("Linked expense was not found.", 400) };
    }

    const expenseBarangay = canonicalizeBarangay(
      String(expense.barangay ?? ""),
    );
    if (!expenseBarangay || expenseBarangay !== officialBarangay) {
      return {
        error: errorResponse(
          "Forbidden. The linked expense belongs to another barangay.",
          403,
        ),
      };
    }

    return {
      error: errorResponse(
        "The linked expense is not a source record of this report.",
        400,
      ),
    };
  }

  for (const projectId of projectIds) {
    if (sourceProjectIds.has(String(projectId))) continue;

    const { data: project, error } = await admin
      .from("projects")
      .select("id, barangay, location")
      .eq("id", projectId)
      .maybeSingle();

    if (error) {
      console.error("Failed to verify a linked project.", {
        code: error.code,
      });
      return {
        error: errorResponse("Failed to verify the linked project.", 500),
      };
    }

    if (!project) {
      return { error: errorResponse("Linked project was not found.", 400) };
    }

    const projectBarangay =
      canonicalizeBarangay(String(project.location ?? "")) ||
      canonicalizeBarangay(String(project.barangay ?? ""));
    if (!projectBarangay || projectBarangay !== officialBarangay) {
      return {
        error: errorResponse(
          "Forbidden. The linked project belongs to another barangay.",
          403,
        ),
      };
    }

    return {
      error: errorResponse(
        "The linked project is not linked to a source record of this report.",
        400,
      ),
    };
  }

  return null;
}

async function handleArchiveSave(
  req: NextRequest,
  user: User,
  admin: SupabaseClient,
  profileBarangay: string | null,
): Promise<NextResponse> {
  const officialBarangay = canonicalizeBarangay(profileBarangay ?? "");
  if (!officialBarangay) {
    return errorResponse(
      "Forbidden. Your profile has no valid canonical barangay.",
      403,
    );
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return errorResponse("Request body must be multipart form data.", 400);
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return errorResponse("A generated report PDF file is required.", 400);
  }

  const fileError = validateReportArchivePdf(file);
  if (fileError) return errorResponse(fileError, 400);

  const rawKind = readFormField(formData.get("report_kind")).trim();
  if (!isReportKind(rawKind)) {
    return errorResponse(
      "Invalid report type. Use 'liquidation' or 'financial-summary'.",
      400,
    );
  }
  const reportKind = rawKind as ReportKind;

  const period = validateReportArchivePeriod(
    readFormField(formData.get("period_start")).trim(),
    readFormField(formData.get("period_end")).trim(),
  );
  if ("error" in period) return errorResponse(period.error, 400);

  const rawInclude = readFormField(formData.get("include_receipts"))
    .trim()
    .toLowerCase();
  let includeReceipts = false;
  if (rawInclude === "true") {
    includeReceipts = true;
  } else if (rawInclude !== "" && rawInclude !== "false") {
    return errorResponse("include_receipts must be true or false.", 400);
  }

  const projectIdStrings = parseFormList(formData, "project_ids");
  if (projectIdStrings.length > REPORT_ARCHIVE_MAX_LINKS) {
    return errorResponse(
      `You can link up to ${REPORT_ARCHIVE_MAX_LINKS} projects.`,
      400,
    );
  }
  const projectIds: number[] = [];
  for (const raw of projectIdStrings) {
    if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw))) {
      return errorResponse("Invalid project link reference.", 400);
    }
    projectIds.push(Number(raw));
  }

  const expenseIdStrings = parseFormList(formData, "expense_ids");
  if (expenseIdStrings.length > REPORT_ARCHIVE_MAX_LINKS) {
    return errorResponse(
      `You can link up to ${REPORT_ARCHIVE_MAX_LINKS} expenses.`,
      400,
    );
  }
  for (const raw of expenseIdStrings) {
    if (!UUID_RE.test(raw)) {
      return errorResponse("Invalid expense link reference.", 400);
    }
  }

  const linkError = await validateArchiveLinks(
    admin,
    officialBarangay,
    reportKind,
    period.periodStart,
    period.periodEnd,
    projectIds,
    expenseIdStrings,
  );
  if (linkError) return linkError.error;

  const bytes = Buffer.from(await file.arrayBuffer());
  if (!hasPdfSignature(bytes)) {
    return errorResponse("The uploaded file is not a valid PDF.", 400);
  }

  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const fileName = file.name.trim().slice(0, 200);

  try {
    await ensureReceiptBucket(admin);
  } catch (bucketError) {
    console.error("Failed to prepare private storage for archived reports.", {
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

  const storagePath = `${user.id}/${randomUUID()}-${sanitizeReceiptFileName(
    fileName,
  )}`;

  const { error: uploadError } = await admin.storage
    .from(RECEIPT_BUCKET)
    .upload(storagePath, bytes, {
      contentType: "application/pdf",
      upsert: false,
    });

  if (uploadError) {
    console.error("Failed to upload archived report PDF.", {
      message: uploadError.message,
    });
    return errorResponse(
      "Failed to upload the report PDF. No archive was saved.",
      500,
    );
  }

  const { data: saved, error: saveError } = await admin.rpc(
    "archive_generated_report",
    {
      p_report_kind: reportKind,
      p_period_start: period.periodStart,
      p_period_end: period.periodEnd,
      p_include_receipts: includeReceipts,
      p_uploaded_by: user.id,
      p_storage_path: storagePath,
      p_file_name: fileName,
      p_mime_type: "application/pdf",
      p_size_bytes: file.size,
      p_sha256: sha256,
      p_project_ids: projectIds,
      p_expense_ids: expenseIdStrings,
    },
  );

  const result = (saved ?? null) as {
    archive?: Record<string, unknown>;
    document?: Record<string, unknown>;
    links?: Record<string, unknown>[];
  } | null;
  const archive = result?.archive ?? null;
  const document = result?.document ?? null;

  if (saveError || !archive || !document) {
    if (saveError) {
      console.error("Failed to save archived report metadata.", {
        code: saveError.code,
      });
    }

    const cleaned = await cleanupUploadedFile(admin, storagePath);
    const mapped = saveError
      ? reportArchiveWriteError(saveError)
      : { error: "Failed to save the archived report.", status: 500 };

    if (!cleaned) {
      return NextResponse.json(
        {
          error: `${mapped.error} The uploaded report PDF could not be cleaned up; contact an administrator.`,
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

  const archiveId = String(archive.id ?? "");
  const documentId = String(document.id ?? "");
  if (!archiveId || !documentId) {
    const cleaned = await cleanupUploadedFile(admin, storagePath);
    return NextResponse.json(
      {
        error: cleaned
          ? "Failed to save the archived report. No archive was saved."
          : "Failed to save the archived report. The uploaded report PDF could not be cleaned up; contact an administrator.",
        cleanup: cleaned ? "completed" : "failed",
      },
      { status: 500 },
    );
  }

  return NextResponse.json(
    {
      data: {
        id: archiveId,
        documentId,
        reportKind: archive.report_kind ?? reportKind,
        periodStart: archive.period_start ?? period.periodStart,
        periodEnd: archive.period_end ?? period.periodEnd,
        includeReceipts: Boolean(archive.include_receipts ?? includeReceipts),
        barangay: archive.barangay ?? officialBarangay,
        uploadedBy: archive.uploaded_by ?? user.id,
        recordedAt: archive.recorded_at,
        document: {
          id: documentId,
          fileName: document.file_name ?? fileName,
          mimeType: document.mime_type ?? "application/pdf",
          sizeBytes: document.size_bytes ?? file.size,
          sha256: document.sha256 ?? sha256,
          createdAt: document.created_at,
        },
        links: {
          projectIds,
          expenseIds: expenseIdStrings,
        },
        url: `/api/documents/${documentId}`,
      },
    },
    { status: 201 },
  );
}

export async function POST(req: NextRequest) {
  try {
    const context = await getAuthenticatedUser();
    if ("error" in context) return context.error;

    const { user, admin } = context;

    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("role_type, approval_status, barangay")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError) {
      console.error("Failed to load report archive uploader profile.", {
        code: profileError.code,
      });
      return errorResponse("Failed to verify archive permissions.", 500);
    }

    if (
      !profile ||
      !(REPORT_ARCHIVE_WRITE_ROLES as readonly string[]).includes(
        profile.role_type ?? "",
      )
    ) {
      return errorResponse(
        "Forbidden. Only an approved SK Chairperson or SK Treasurer may archive reports.",
        403,
      );
    }

    if (profile.approval_status !== "approved") {
      return errorResponse(
        "Forbidden. Your account must be approved before archiving reports.",
        403,
      );
    }

    return await handleArchiveSave(
      req,
      user,
      admin,
      profile.barangay ?? null,
    );
  } catch (error) {
    console.error("Unexpected report archive save failure.", {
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
      .select("role_type, approval_status, barangay")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError) {
      console.error("Failed to load report archive viewer profile.", {
        code: profileError.code,
      });
      return errorResponse("Failed to verify archive permissions.", 500);
    }

    const role = profile?.role_type ?? "";
    if (
      !profile ||
      profile.approval_status !== "approved" ||
      !(REPORT_ARCHIVE_VIEW_ROLES as readonly string[]).includes(role)
    ) {
      return errorResponse(
        "Forbidden. An approved SK official or oversight account is required to view archived reports.",
        403,
      );
    }

    const isGlobalViewer = (
      REPORT_ARCHIVE_OVERSIGHT_ROLES as readonly string[]
    ).includes(role);
    const isBarangayViewer = (
      REPORT_ARCHIVE_BARANGAY_ROLES as readonly string[]
    ).includes(role);

    const officialBarangay = canonicalizeBarangay(profile.barangay ?? "");
    let scopeBarangay: string | null = null;

    if (isBarangayViewer && !isGlobalViewer) {
      if (!officialBarangay) {
        return errorResponse(
          "Forbidden. Your profile has no valid canonical barangay.",
          403,
        );
      }
      scopeBarangay = officialBarangay;
    }

    const searchParams = req.nextUrl.searchParams;

    const barangayParam = searchParams.get("barangay");
    if (barangayParam !== null) {
      if (barangayParam.length > 120) {
        return errorResponse("Invalid barangay filter.", 400);
      }

      const requestedBarangay = canonicalizeBarangay(barangayParam);
      if (!requestedBarangay) {
        return errorResponse(
          "Invalid barangay filter. Use a registered canonical barangay.",
          400,
        );
      }

      if (
        isBarangayViewer &&
        !isGlobalViewer &&
        requestedBarangay !== officialBarangay
      ) {
        return errorResponse(
          "Forbidden. You may only list report archives for your own barangay.",
          403,
        );
      }

      scopeBarangay = requestedBarangay;
    }

    const kindParam = searchParams.get("report_kind");
    let kindFilter: ReportKind | null = null;
    if (kindParam !== null && kindParam !== "") {
      if (!isReportKind(kindParam)) {
        return errorResponse(
          "Invalid report kind filter. Use 'liquidation' or 'financial-summary'.",
          400,
        );
      }
      kindFilter = kindParam;
    }

    const periodStartParam = searchParams.get("period_start");
    let periodStartFilter: string | null = null;
    if (periodStartParam !== null && periodStartParam !== "") {
      if (!isRealIsoDate(periodStartParam)) {
        return errorResponse(
          "Invalid period_start filter. Use a real YYYY-MM-DD date.",
          400,
        );
      }
      periodStartFilter = periodStartParam;
    }

    const periodEndParam = searchParams.get("period_end");
    let periodEndFilter: string | null = null;
    if (periodEndParam !== null && periodEndParam !== "") {
      if (!isRealIsoDate(periodEndParam)) {
        return errorResponse(
          "Invalid period_end filter. Use a real YYYY-MM-DD date.",
          400,
        );
      }
      periodEndFilter = periodEndParam;
    }

    if (
      periodStartFilter &&
      periodEndFilter &&
      periodStartFilter > periodEndFilter
    ) {
      return errorResponse(
        "Invalid period filter. period_start must not be after period_end.",
        400,
      );
    }

    let query = admin
      .from("report_archives")
      .select(
        "id, document_id, report_kind, period_start, period_end, include_receipts, barangay, uploaded_by, recorded_at",
      )
      .order("recorded_at", { ascending: false })
      .limit(ARCHIVE_LIST_LIMIT);

    if (scopeBarangay) {
      query = query.eq("barangay", scopeBarangay);
    }
    if (kindFilter) {
      query = query.eq("report_kind", kindFilter);
    }
    if (periodStartFilter) {
      query = query.gte("period_start", periodStartFilter);
    }
    if (periodEndFilter) {
      query = query.lte("period_end", periodEndFilter);
    }

    const { data: archiveRows, error: archivesError } = await query;
    if (archivesError) {
      console.error("Failed to load archived reports.", {
        code: archivesError.code,
      });
      return errorResponse("Failed to load archived reports.", 500);
    }

    const rows = (archiveRows ?? []) as Record<string, unknown>[];
    const documentIds = [
      ...new Set(
        rows
          .map((row) => row.document_id)
          .filter((id): id is string => typeof id === "string" && id.length > 0),
      ),
    ];
    const archiveIds = rows
      .map((row) => row.id)
      .filter((id): id is string => typeof id === "string" && id.length > 0);

    const documentsById = new Map<string, Record<string, unknown>>();
    if (documentIds.length > 0) {
      const { data: documentRows, error: documentsError } = await admin
        .from("documents")
        .select("id, file_name, mime_type, size_bytes, sha256, created_at")
        .in("id", documentIds);

      if (documentsError) {
        console.error("Failed to load archived report documents.", {
          code: documentsError.code,
        });
        return errorResponse("Failed to load archived report files.", 500);
      }

      for (const doc of (documentRows ?? []) as Record<string, unknown>[]) {
        if (typeof doc.id === "string") documentsById.set(doc.id, doc);
      }
    }

    const linksByArchive = new Map<
      string,
      { projectIds: number[]; expenseIds: string[] }
    >();
    if (archiveIds.length > 0) {
      const { data: linkRows, error: linksError } = await admin
        .from("report_archive_links")
        .select("report_archive_id, project_id, expense_id")
        .in("report_archive_id", archiveIds);

      if (linksError) {
        console.error("Failed to load archived report links.", {
          code: linksError.code,
        });
        return errorResponse("Failed to load archived report links.", 500);
      }

      for (const link of (linkRows ?? []) as Record<string, unknown>[]) {
        const key = typeof link.report_archive_id === "string"
          ? link.report_archive_id
          : "";
        if (!key) continue;
        const entry = linksByArchive.get(key) ?? {
          projectIds: [],
          expenseIds: [],
        };
        if (link.project_id !== null && link.project_id !== undefined) {
          entry.projectIds.push(Number(link.project_id));
        }
        if (typeof link.expense_id === "string") {
          entry.expenseIds.push(link.expense_id);
        }
        linksByArchive.set(key, entry);
      }
    }

    const data = rows.map((row) => {
      const archiveId = String(row.id ?? "");
      const documentId = String(row.document_id ?? "");
      const doc = documentsById.get(documentId);
      return {
        id: archiveId,
        documentId,
        reportKind: row.report_kind,
        periodStart: row.period_start,
        periodEnd: row.period_end,
        includeReceipts: Boolean(row.include_receipts),
        barangay: row.barangay,
        uploadedBy: row.uploaded_by,
        recordedAt: row.recorded_at,
        document: doc
          ? {
              id: documentId,
              fileName: doc.file_name,
              mimeType: doc.mime_type,
              sizeBytes: doc.size_bytes,
              sha256: doc.sha256,
              createdAt: doc.created_at,
            }
          : null,
        links: linksByArchive.get(archiveId) ?? {
          projectIds: [],
          expenseIds: [],
        },
        url: `/api/documents/${documentId}`,
      };
    });

    return NextResponse.json({
      data,
      meta: {
        count: data.length,
        reportKind: kindFilter,
        periodStart: periodStartFilter,
        periodEnd: periodEndFilter,
        barangay: scopeBarangay,
      },
    });
  } catch (error) {
    console.error("Unexpected archived report lookup failure.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return errorResponse("Internal server error.", 500);
  }
}
