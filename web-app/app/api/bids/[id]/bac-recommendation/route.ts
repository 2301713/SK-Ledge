import { createHash, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { canonicalizeBarangay } from "@/lib/batangasBarangays";
import {
  bacRecommendationWriteError,
  isBidUuid,
  validateBacRecommendationPayload,
} from "@/lib/bidBacRecommendation";
import { BIDDING_NOT_APPROVED_MESSAGE } from "@/lib/projectApproval";
import {
  RECEIPT_BUCKET,
  RECEIPT_MAX_BYTES,
  RECEIPT_MIME_TYPES,
  sanitizeReceiptFileName,
  validateReceiptFile,
} from "@/lib/receipts";
import { requireApprovedBidRecommendationRecorder } from "@/lib/serverAuth";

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

async function cleanupUploadedFile(
  admin: SupabaseClient,
  path: string,
): Promise<boolean> {
  const { error } = await admin.storage.from(RECEIPT_BUCKET).remove([path]);
  if (error) {
    console.error("Failed to clean up BAC recommendation document.", {
      message: error.message,
    });
    return false;
  }
  return true;
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: bidId } = await context.params;
    if (!isBidUuid(bidId)) {
      return errorResponse("Invalid bid reference.", 400);
    }

    const auth = await requireApprovedBidRecommendationRecorder();
    if ("error" in auth) return auth.error;

    const { admin, barangay, user } = auth;

    let formData: FormData;
    try {
      formData = await req.formData();
    } catch {
      return errorResponse("Request body must be multipart form data.", 400);
    }

    const validation = validateBacRecommendationPayload({
      bac_author_name: formData.get("bac_author_name"),
      bac_author_role: formData.get("bac_author_role"),
      recommendation_remarks: formData.get("recommendation_remarks"),
    });
    if ("error" in validation) {
      return errorResponse(validation.error, 400);
    }

    const file = formData.get("file");
    if (!(file instanceof File)) {
      return errorResponse(
        "A signed BAC recommendation document is required.",
        400,
      );
    }

    const fileError = validateReceiptFile(file);
    if (fileError) return errorResponse(fileError, 400);

    const { data: bid, error: bidError } = await admin
      .from("bids")
      .select("id, project_id, status, vendor_name")
      .eq("id", bidId)
      .maybeSingle();

    if (bidError) {
      console.error("Failed to load bid for BAC recommendation.", {
        code: bidError.code,
      });
      return errorResponse("Failed to load the bid.", 500);
    }

    if (!bid) {
      return errorResponse("The selected bid was not found.", 404);
    }

    const { data: project, error: projectError } = await admin
      .from("projects")
      .select("id, name, status, barangay, location")
      .eq("id", bid.project_id)
      .maybeSingle();

    if (projectError) {
      console.error("Failed to load project for BAC recommendation.", {
        code: projectError.code,
      });
      return errorResponse("Failed to load the project.", 500);
    }

    if (!project) {
      return errorResponse("The project for this bid was not found.", 404);
    }

    if (project.status !== "Approved") {
      return errorResponse(BIDDING_NOT_APPROVED_MESSAGE, 409);
    }

    const projectBarangay =
      canonicalizeBarangay(project.location ?? "") ||
      canonicalizeBarangay(project.barangay ?? "");

    if (!projectBarangay || projectBarangay !== barangay) {
      return errorResponse(
        "Forbidden. You may only record a BAC recommendation for a project in your own barangay.",
        403,
      );
    }

    const bidStatus = String(bid.status).trim().toLowerCase();
    if (bidStatus !== "pending" && bidStatus !== "recommended") {
      return errorResponse(
        "Only a pending or already recommended bid can receive a BAC recommendation.",
        409,
      );
    }

    let bucketError = false;
    try {
      await ensureReceiptBucket(admin);
    } catch (error) {
      bucketError = true;
      console.error("Failed to prepare private storage for BAC recommendation.", {
        message: error instanceof Error ? error.message : "UnknownError",
      });
    }

    if (bucketError) {
      return errorResponse(
        "Failed to prepare private document storage. Try again.",
        500,
      );
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const storagePath = `${user.id}/bac-recommendations/${bidId}/${randomUUID()}-${sanitizeReceiptFileName(
      file.name,
    )}`;

    const { error: uploadError } = await admin.storage
      .from(RECEIPT_BUCKET)
      .upload(storagePath, bytes, {
        contentType: file.type,
        upsert: false,
      });

    if (uploadError) {
      console.error("Failed to upload BAC recommendation document.", {
        message: uploadError.message,
      });
      return errorResponse(
        "Failed to upload the BAC recommendation document. No record was saved.",
        500,
      );
    }

    const { data: saved, error: saveError } = await admin.rpc(
      "record_bac_recommendation",
      {
        p_bid_id: bidId,
        p_barangay: barangay,
        p_bac_author_name: validation.value.bacAuthorName,
        p_bac_author_role: validation.value.bacAuthorRole,
        p_recommendation_remarks: validation.value.recommendationRemarks,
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
        console.error("Failed to save BAC recommendation.", {
          code: saveError.code,
        });
      }

      const cleaned = await cleanupUploadedFile(admin, storagePath);
      const mapped = saveError
        ? bacRecommendationWriteError(saveError)
        : { error: "Failed to save the BAC recommendation.", status: 500 };

      if (!cleaned) {
        return NextResponse.json(
          {
            error: `${mapped.error} The uploaded recommendation document could not be cleaned up; contact an administrator.`,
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

    const result = saved as Record<string, unknown>;
    return NextResponse.json(
      {
        data: {
          recommendation: result.recommendation ?? null,
          document: result.document ?? null,
          bid: result.bid ?? null,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("Unexpected BAC recommendation save failure.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return errorResponse("Internal server error.", 500);
  }
}
