import { createHash, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  RECEIPT_BUCKET,
  RECEIPT_MAX_BYTES,
  RECEIPT_MIME_TYPES,
  sanitizeReceiptFileName,
  validateReceiptFile,
} from "@/lib/receipts";
import {
  receivedFundWriteError,
  sumReceivedFundAmounts,
  validateReceivedFundPayload,
} from "@/lib/receivedFunds";
import {
  requireApprovedReceivedFundViewer,
  requireApprovedTreasurer,
} from "@/lib/serverAuth";
import { validateReceivedFundLinks } from "@/lib/serverFunds";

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

export async function GET() {
  try {
    const auth = await requireApprovedReceivedFundViewer();
    if ("error" in auth) return auth.error;

    const { admin, barangay, profile } = auth;

    let fundQuery = admin
      .from("received_funds")
      .select("*")
      .order("received_date", { ascending: false })
      .order("recorded_at", { ascending: false });

    if (barangay) {
      fundQuery = fundQuery.eq("barangay", barangay);
    }

    const { data: rows, error: fundError } = await fundQuery;
    if (fundError) {
      console.error("Failed to load received funds.", {
        code: fundError.code,
      });
      return errorResponse("Failed to load received-fund records.", 500);
    }

    const funds = rows ?? [];
    const fundIds = funds
      .map((row) => row.id)
      .filter((id): id is string => typeof id === "string" && id.length > 0);

    const documentsByFund = new Map<string, Record<string, unknown>[]>();
    if (fundIds.length > 0) {
      const { data: documents, error: documentError } = await admin
        .from("documents")
        .select(
          "id, received_fund_id, file_name, mime_type, size_bytes, sha256, created_at",
        )
        .in("received_fund_id", fundIds)
        .order("created_at", { ascending: true });

      if (documentError) {
        console.error("Failed to load received-fund documents.", {
          code: documentError.code,
        });
        return errorResponse(
          "Failed to load received-fund supporting documents.",
          500,
        );
      }

      for (const document of documents ?? []) {
        const fundId = String(document.received_fund_id ?? "");
        if (!fundId) continue;
        const list = documentsByFund.get(fundId) ?? [];
        list.push(document);
        documentsByFund.set(fundId, list);
      }
    }

    const entries = funds.map((row) => ({
      ...row,
      documents: documentsByFund.get(String(row.id)) ?? [],
    }));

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
        console.error("Failed to load received-fund link options.", {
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
      data: entries,
      meta: {
        count: entries.length,
        total_recorded_centavos: sumReceivedFundAmounts(entries),
        barangay: barangay ?? null,
        synced_at: new Date().toISOString(),
      },
      ...(options ? { options } : {}),
    });
  } catch (error) {
    console.error("Unexpected received-fund lookup failure.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return errorResponse("Internal server error.", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireApprovedTreasurer();
    if ("error" in auth) return auth.error;

    const { admin, barangay, user } = auth;

    let formData: FormData;
    try {
      formData = await req.formData();
    } catch {
      return errorResponse("Request body must be multipart form data.", 400);
    }

    const validation = validateReceivedFundPayload({
      received_date: formData.get("received_date"),
      source: formData.get("source"),
      amount: formData.get("amount"),
      project_id: formData.get("project_id"),
      abyip_ppa_id: formData.get("abyip_ppa_id"),
    });

    if ("error" in validation) {
      return errorResponse(validation.error, 400);
    }

    const file = formData.get("file");
    if (!(file instanceof File)) {
      return errorResponse(
        "An official receipt or other supporting document is required.",
        400,
      );
    }

    const fileError = validateReceiptFile(file);
    if (fileError) {
      return errorResponse(fileError, 400);
    }

    const fund = validation.value;
    const linkError = await validateReceivedFundLinks(
      admin,
      barangay,
      fund.project_id,
      fund.abyip_ppa_id,
    );
    if (linkError) {
      return errorResponse(linkError.error, linkError.status);
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const sha256 = createHash("sha256").update(bytes).digest("hex");

    try {
      await ensureReceiptBucket(admin);
    } catch (bucketError) {
      console.error("Failed to prepare private storage for received funds.", {
        message:
          bucketError instanceof Error ? bucketError.message : "UnknownError",
      });
      return errorResponse(
        "Failed to prepare private document storage. Try again.",
        500,
      );
    }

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
      console.error("Failed to upload received-fund supporting document.", {
        message: uploadError.message,
      });
      return errorResponse(
        "Failed to upload the supporting document. No record was saved.",
        500,
      );
    }

    const { data: saved, error: saveError } = await admin.rpc(
      "record_received_fund",
      {
        p_barangay: barangay,
        p_received_date: fund.received_date,
        p_source: fund.source,
        p_amount_centavos: fund.amount_centavos,
        p_project_id: fund.project_id,
        p_abyip_ppa_id: fund.abyip_ppa_id,
        p_recorded_by: user.id,
        p_storage_path: storagePath,
        p_file_name: file.name.slice(0, 200),
        p_mime_type: file.type,
        p_size_bytes: file.size,
        p_sha256: sha256,
      },
    );

    if (saveError || !saved) {
      if (saveError) {
        console.error("Failed to save received-fund record.", {
          code: saveError.code,
        });
      }

      const { error: cleanupError } = await admin.storage
        .from(RECEIPT_BUCKET)
        .remove([storagePath]);

      const mapped = saveError
        ? receivedFundWriteError(saveError)
        : { error: "Failed to save the received-fund record.", status: 500 };

      if (cleanupError) {
        console.error("Failed to clean up received-fund document.", {
          message: cleanupError.message,
        });
        return NextResponse.json(
          {
            error: `${mapped.error} The uploaded supporting document could not be cleaned up; contact an administrator.`,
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
      received_fund?: Record<string, unknown>;
      document?: Record<string, unknown>;
    };

    return NextResponse.json(
      {
        data: {
          ...(result.received_fund ?? {}),
          documents: result.document ? [result.document] : [],
        },
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("Unexpected received-fund save failure.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return errorResponse("Internal server error.", 500);
  }
}
