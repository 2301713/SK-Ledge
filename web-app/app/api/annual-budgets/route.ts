import { createHash, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ANNUAL_BUDGET_SUPPORT_KIND,
  annualBudgetWriteError,
  validateAnnualBudgetPayload,
} from "@/lib/annualBudgets";
import {
  requireApprovedAnnualBudgetRecorder,
  requireApprovedAnnualBudgetViewer,
} from "@/lib/serverAuth";
import { validateAnnualBudgetLinks } from "@/lib/serverAnnualBudgets";
import {
  RECEIPT_BUCKET,
  RECEIPT_MAX_BYTES,
  RECEIPT_MAX_FILES,
  RECEIPT_MIME_TYPES,
  sanitizeReceiptFileName,
  validateReceiptFile,
} from "@/lib/receipts";

export const runtime = "nodejs";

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
    console.error("Failed to clean up Annual Budget supporting documents.", {
      message: error.message,
    });
    return false;
  }
  return true;
}

const readFormField = (value: FormDataEntryValue | null) =>
  typeof value === "string" ? value : "";

export async function GET() {
  try {
    const auth = await requireApprovedAnnualBudgetViewer();
    if ("error" in auth) return auth.error;

    const { admin, barangay, profile } = auth;

    let budgetQuery = admin
      .from("annual_budgets")
      .select("*")
      .order("budget_year", { ascending: false })
      .order("recorded_at", { ascending: false });

    if (barangay) {
      budgetQuery = budgetQuery.eq("barangay", barangay);
    }

    const { data: budgetRows, error: budgetError } = await budgetQuery;
    if (budgetError) {
      console.error("Failed to load Annual Budget records.", {
        code: budgetError.code,
      });
      return errorResponse("Failed to load Annual Budget records.", 500);
    }

    const budgets = (budgetRows ?? []) as Record<string, unknown>[];
    const budgetIds = budgets
      .map((row) => row.id)
      .filter((id): id is string => typeof id === "string" && id.length > 0);

    const lineItemsByBudget = new Map<string, Record<string, unknown>[]>();
    const documentsByBudget = new Map<string, Record<string, unknown>[]>();
    const projectIds = new Set<number>();
    const ppaIds = new Set<string>();

    if (budgetIds.length > 0) {
      const [lineResult, documentResult] = await Promise.all([
        admin
          .from("annual_budget_line_items")
          .select(
            "id, annual_budget_id, abyip_ppa_id, project_id, amount_centavos, created_at",
          )
          .in("annual_budget_id", budgetIds)
          .order("created_at", { ascending: true }),
        admin
          .from("documents")
          .select(
            "id, annual_budget_id, file_name, mime_type, size_bytes, sha256, created_at",
          )
          .in("annual_budget_id", budgetIds)
          .eq("document_kind", ANNUAL_BUDGET_SUPPORT_KIND)
          .order("created_at", { ascending: true }),
      ]);

      if (lineResult.error) {
        console.error("Failed to load Annual Budget line items.", {
          code: lineResult.error.code,
        });
        return errorResponse("Failed to load Annual Budget line items.", 500);
      }
      if (documentResult.error) {
        console.error("Failed to load Annual Budget documents.", {
          code: documentResult.error.code,
        });
        return errorResponse(
          "Failed to load Annual Budget supporting documents.",
          500,
        );
      }

      for (const row of (lineResult.data ?? []) as Record<string, unknown>[]) {
        const budgetId = String(row.annual_budget_id ?? "");
        if (!budgetId) continue;
        const list = lineItemsByBudget.get(budgetId) ?? [];
        list.push(row);
        lineItemsByBudget.set(budgetId, list);

        if (
          row.project_id !== null &&
          row.project_id !== undefined &&
          Number.isSafeInteger(Number(row.project_id))
        ) {
          projectIds.add(Number(row.project_id));
        }
        if (typeof row.abyip_ppa_id === "string" && row.abyip_ppa_id) {
          ppaIds.add(row.abyip_ppa_id);
        }
      }

      for (const row of (documentResult.data ?? []) as Record<
        string,
        unknown
      >[]) {
        const budgetId = String(row.annual_budget_id ?? "");
        if (!budgetId) continue;
        const list = documentsByBudget.get(budgetId) ?? [];
        list.push(row);
        documentsByBudget.set(budgetId, list);
      }
    }

    const projectsById = new Map<number, Record<string, unknown>>();
    const ppasById = new Map<string, Record<string, unknown>>();

    if (projectIds.size > 0) {
      const { data: projects, error } = await admin
        .from("projects")
        .select("id, name, fiscal_year")
        .in("id", [...projectIds]);

      if (error) {
        console.error("Failed to load Annual Budget linked projects.", {
          code: error.code,
        });
        return errorResponse("Failed to load linked project details.", 500);
      }
      for (const project of (projects ?? []) as Record<string, unknown>[]) {
        projectsById.set(Number(project.id), project);
      }
    }

    if (ppaIds.size > 0) {
      const { data: ppas, error } = await admin
        .from("abyip_ppas")
        .select("id, reference_code, title, budget_year")
        .in("id", [...ppaIds]);

      if (error) {
        console.error("Failed to load Annual Budget linked ABYIP PPAs.", {
          code: error.code,
        });
        return errorResponse("Failed to load linked ABYIP PPA details.", 500);
      }
      for (const ppa of (ppas ?? []) as Record<string, unknown>[]) {
        if (typeof ppa.id === "string") ppasById.set(ppa.id, ppa);
      }
    }

    const data = budgets.map((budget) => {
      const budgetId = String(budget.id ?? "");
      const lines = (lineItemsByBudget.get(budgetId) ?? []).map((line) => {
        const project =
          line.project_id != null
            ? projectsById.get(Number(line.project_id))
            : null;
        const ppa =
          typeof line.abyip_ppa_id === "string"
            ? ppasById.get(line.abyip_ppa_id)
            : null;

        return {
          ...line,
          project_name: project?.name ?? null,
          project_fiscal_year: project?.fiscal_year ?? null,
          abyip_ppa_reference_code: ppa?.reference_code ?? null,
          abyip_ppa_title: ppa?.title ?? null,
          abyip_ppa_budget_year: ppa?.budget_year ?? null,
        };
      });

      return {
        ...budget,
        line_items: lines,
        documents: documentsByBudget.get(budgetId) ?? [],
      };
    });

    let options:
      | {
          projects: Record<string, unknown>[];
          abyip_ppas: Record<string, unknown>[];
        }
      | undefined;

    if (profile.role_type === "SK_Treasurer" && barangay) {
      const [projectsResult, ppasResult] = await Promise.all([
        admin
          .from("projects")
          .select("id, name, fiscal_year")
          .eq("barangay", barangay)
          .order("name"),
        admin
          .from("abyip_ppas")
          .select("id, reference_code, title, budget_year")
          .eq("barangay", barangay)
          .order("budget_year", { ascending: false }),
      ]);

      if (projectsResult.error || ppasResult.error) {
        console.error("Failed to load Annual Budget link options.", {
          projectsCode: projectsResult.error?.code,
          ppasCode: ppasResult.error?.code,
        });
        return errorResponse(
          "Failed to load related project and plan options.",
          500,
        );
      }

      options = {
        projects: projectsResult.data ?? [],
        abyip_ppas: ppasResult.data ?? [],
      };
    }

    return NextResponse.json({
      data,
      meta: {
        count: data.length,
        barangay: barangay ?? null,
        synced_at: new Date().toISOString(),
      },
      ...(options ? { options } : {}),
    });
  } catch (error) {
    console.error("Unexpected Annual Budget lookup failure.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return errorResponse("Internal server error.", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireApprovedAnnualBudgetRecorder();
    if ("error" in auth) return auth.error;

    const { admin, barangay, user } = auth;

    let formData: FormData;
    try {
      formData = await req.formData();
    } catch {
      return errorResponse("Request body must be multipart form data.", 400);
    }

    const validation = validateAnnualBudgetPayload({
      budget_year: readFormField(formData.get("budget_year")),
      total_amount: readFormField(formData.get("total_amount")),
      approval_body: readFormField(formData.get("approval_body")),
      approval_decision: readFormField(formData.get("approval_decision")),
      approval_date: readFormField(formData.get("approval_date")),
      approval_notes: readFormField(formData.get("approval_notes")),
      line_items: readFormField(formData.get("line_items")),
    });

    if ("error" in validation) {
      return errorResponse(validation.error, 400);
    }

    const budget = validation.value;

    const incoming = formData
      .getAll("files")
      .filter((entry): entry is File => entry instanceof File)
      .filter((file) => file.name.length > 0 || file.size > 0);

    if (incoming.length === 0) {
      return errorResponse(
        "Attach at least one Annual Budget or approval supporting document.",
        400,
      );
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

    const linkError = await validateAnnualBudgetLinks(
      admin,
      barangay,
      budget.budget_year,
      budget.line_items,
    );
    if (linkError) {
      return errorResponse(linkError.error, linkError.status);
    }

    try {
      await ensureReceiptBucket(admin);
    } catch (bucketError) {
      console.error("Failed to prepare private storage for Annual Budget.", {
        message:
          bucketError instanceof Error ? bucketError.message : "UnknownError",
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
        console.error("Failed to upload Annual Budget supporting document.", {
          message: uploadError.message,
        });
        const cleaned = await cleanupUploadedFiles(admin, uploadedPaths);
        if (!cleaned) {
          return NextResponse.json(
            {
              error:
                "Failed to upload a supporting document. Previously uploaded documents could not be cleaned up; contact an administrator.",
              cleanup: "failed",
            },
            { status: 500 },
          );
        }
        return NextResponse.json(
          {
            error:
              "Failed to upload a supporting document. No Annual Budget was recorded.",
            ...(uploadedPaths.length > 0 ? { cleanup: "completed" } : {}),
          },
          { status: 500 },
        );
      }

      uploadedPaths.push(storagePath);
      documents.push({
        storagePath,
        fileName: file.name.trim().slice(0, 200),
        mimeType: file.type,
        sizeBytes: file.size,
        sha256,
      });
    }

    const { data: saved, error: saveError } = await admin.rpc(
      "record_annual_budget",
      {
        p_barangay: barangay,
        p_budget_year: budget.budget_year,
        p_total_amount_centavos: budget.total_amount_centavos,
        p_approval_body: budget.approval_body,
        p_approval_decision: budget.approval_decision,
        p_approval_date: budget.approval_date,
        p_approval_notes: budget.approval_notes,
        p_recorded_by: user.id,
        p_line_ppa_ids: budget.line_items.map((line) => line.abyip_ppa_id),
        p_line_project_ids: budget.line_items.map((line) => line.project_id),
        p_line_amounts: budget.line_items.map((line) => line.amount_centavos),
        p_storage_paths: documents.map((document) => document.storagePath),
        p_file_names: documents.map((document) => document.fileName),
        p_mime_types: documents.map((document) => document.mimeType),
        p_size_bytes: documents.map((document) => document.sizeBytes),
        p_sha256: documents.map((document) => document.sha256),
      },
    );

    const result = (saved ?? null) as {
      annual_budget?: Record<string, unknown>;
      line_items?: Record<string, unknown>[];
      documents?: Record<string, unknown>[];
    } | null;

    if (saveError || !result?.annual_budget) {
      if (saveError) {
        console.error("Failed to save Annual Budget.", {
          code: saveError.code,
        });
      }

      const cleaned = await cleanupUploadedFiles(admin, uploadedPaths);
      const mapped = saveError
        ? annualBudgetWriteError(saveError)
        : { error: "Failed to save the Annual Budget.", status: 500 };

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

    return NextResponse.json(
      {
        data: {
          ...result.annual_budget,
          line_items: Array.isArray(result.line_items)
            ? result.line_items
            : [],
          documents: Array.isArray(result.documents) ? result.documents : [],
        },
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("Unexpected Annual Budget save failure.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return errorResponse("Internal server error.", 500);
  }
}
