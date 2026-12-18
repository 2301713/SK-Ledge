import { createHash, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { canonicalizeBarangay } from "@/lib/batangasBarangays";
import {
  parseProcurementDocumentTypes,
  procurementMethodWriteError,
  validateProcurementDocumentSet,
  validateProcurementMethodPayload,
  type ProcurementDocumentType,
} from "@/lib/procurementMethods";
import {
  RECEIPT_BUCKET,
  RECEIPT_MAX_BYTES,
  RECEIPT_MAX_FILES,
  RECEIPT_MIME_TYPES,
  sanitizeReceiptFileName,
  validateReceiptFile,
} from "@/lib/receipts";
import {
  requireApprovedProcurementRecorder,
  requireApprovedProcurementViewer,
} from "@/lib/serverAuth";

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

const projectBarangay = (project: Record<string, unknown>) =>
  canonicalizeBarangay(String(project.barangay ?? "")) ||
  canonicalizeBarangay(String(project.location ?? "")) ||
  String(project.barangay ?? project.location ?? "").trim();

async function loadProject(
  admin: SupabaseClient,
  projectId: number,
): Promise<
  | { error: string; status: number }
  | { project: Record<string, unknown>; barangay: string }
> {
  const { data: project, error } = await admin
    .from("projects")
    .select("id, name, status, barangay, location")
    .eq("id", projectId)
    .maybeSingle();

  if (error) {
    console.error("Failed to load project for procurement method.", {
      code: error.code,
    });
    return { error: "Failed to load the project.", status: 500 };
  }

  if (!project) {
    return { error: "Project was not found.", status: 404 };
  }

  return { project, barangay: projectBarangay(project) };
}

async function cleanupUploadedFiles(
  admin: SupabaseClient,
  paths: string[],
): Promise<boolean> {
  if (paths.length === 0) return true;

  const { error } = await admin.storage.from(RECEIPT_BUCKET).remove(paths);
  if (error) {
    console.error("Failed to clean up procurement supporting documents.", {
      message: error.message,
    });
    return false;
  }
  return true;
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireApprovedProcurementViewer();
    if ("error" in auth) return auth.error;

    const { admin, barangay } = auth;
    const rawProjectId = req.nextUrl.searchParams.get("project_id") ?? "";

    if (!/^\d+$/.test(rawProjectId.trim())) {
      return errorResponse("A valid project reference is required.", 400);
    }
    const projectId = Number(rawProjectId.trim());
    if (!Number.isSafeInteger(projectId) || projectId <= 0) {
      return errorResponse("A valid project reference is required.", 400);
    }

    const loaded = await loadProject(admin, projectId);
    if ("error" in loaded) {
      return errorResponse(loaded.error, loaded.status);
    }

    if (barangay && loaded.barangay !== barangay) {
      return errorResponse(
        "Forbidden. The project belongs to a different barangay.",
        403,
      );
    }

    const { data: methodRows, error: methodError } = await admin
      .from("procurement_methods")
      .select("*")
      .eq("project_id", projectId)
      .order("recorded_at", { ascending: true });

    if (methodError) {
      console.error("Failed to load procurement methods.", {
        code: methodError.code,
      });
      return errorResponse("Failed to load the procurement method records.", 500);
    }

    const methods = methodRows ?? [];
    const methodIds = methods
      .map((method) => String(method.id ?? ""))
      .filter((id) => id.length > 0);

    let documents: Record<string, unknown>[] = [];
    if (methodIds.length > 0) {
      const { data: documentRows, error: documentError } = await admin
        .from("documents")
        .select(
          "id, procurement_method_id, procurement_document_type, file_name, mime_type, size_bytes, sha256, created_at",
        )
        .in("procurement_method_id", methodIds);

      if (documentError) {
        console.error("Failed to load procurement supporting documents.", {
          code: documentError.code,
        });
        return errorResponse(
          "Failed to load the procurement supporting documents.",
          500,
        );
      }
      documents = documentRows ?? [];
    }

    const records = methods.map((method) => ({
      ...method,
      documents: documents.filter(
        (document) =>
          String(document.procurement_method_id) === String(method.id),
      ),
    }));

    const [bidsResult, awardsResult] = await Promise.all([
      admin
        .from("bids")
        .select("id, vendor_name, amount_php, status, submitted_on")
        .eq("project_id", projectId),
      admin
        .from("awards")
        .select("id, blockchain_tx_hash, amount, purpose, created_at")
        .eq("project_id", projectId),
    ]);

    if (bidsResult.error || awardsResult.error) {
      console.error("Failed to load procurement link options.", {
        bidsCode: bidsResult.error?.code,
        awardsCode: awardsResult.error?.code,
      });
      return errorResponse(
        "Failed to load related bid and award options.",
        500,
      );
    }

    return NextResponse.json({
      data: records,
      options: {
        bids: bidsResult.data ?? [],
        awards: awardsResult.data ?? [],
      },
    });
  } catch (error) {
    console.error("Unexpected procurement method lookup failure.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return errorResponse("Internal server error.", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireApprovedProcurementRecorder();
    if ("error" in auth) return auth.error;

    const { admin, barangay, user } = auth;

    let formData: FormData;
    try {
      formData = await req.formData();
    } catch {
      return errorResponse("Request body must be multipart form data.", 400);
    }

    const validation = validateProcurementMethodPayload({
      project_id: formData.get("project_id"),
      method_description: formData.get("method_description"),
      activity_type: formData.get("activity_type"),
      bid_id: formData.get("bid_id"),
      award_id: formData.get("award_id"),
    });
    if ("error" in validation) {
      return errorResponse(validation.error, 400);
    }

    const method = validation.value;

    const loaded = await loadProject(admin, method.project_id);
    if ("error" in loaded) {
      return errorResponse(loaded.error, loaded.status);
    }

    if (loaded.barangay !== barangay) {
      return errorResponse(
        "You may only record a procurement method for a project in your own barangay.",
        403,
      );
    }

    if (method.bid_id) {
      const { data: bid, error: bidError } = await admin
        .from("bids")
        .select("id, project_id")
        .eq("id", method.bid_id)
        .maybeSingle();

      if (bidError) {
        console.error("Failed to verify procurement method bid link.", {
          code: bidError.code,
        });
        return errorResponse("Failed to verify the related bid.", 500);
      }
      if (!bid) {
        return errorResponse("The selected bid was not found.", 400);
      }
      if (String(bid.project_id) !== String(method.project_id)) {
        return errorResponse(
          "The selected bid does not belong to this project.",
          400,
        );
      }
    }

    if (method.award_id) {
      const { data: award, error: awardError } = await admin
        .from("awards")
        .select("id, project_id")
        .eq("id", method.award_id)
        .maybeSingle();

      if (awardError) {
        console.error("Failed to verify procurement method award link.", {
          code: awardError.code,
        });
        return errorResponse("Failed to verify the related award.", 500);
      }
      if (!award) {
        return errorResponse("The selected award was not found.", 400);
      }
      if (String(award.project_id) !== String(method.project_id)) {
        return errorResponse(
          "The selected award does not belong to this project.",
          400,
        );
      }
    }

    const incoming = formData
      .getAll("files")
      .filter((entry): entry is File => entry instanceof File)
      .filter((file) => file.name.length > 0 || file.size > 0);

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

    const rawDocumentTypes = formData.getAll("document_types");
    if (
      rawDocumentTypes.length > 0 &&
      rawDocumentTypes.length !== incoming.length
    ) {
      return errorResponse(
        "The supplier document types must match the attached files. Try again.",
        400,
      );
    }

    const parsedDocumentTypes = parseProcurementDocumentTypes(
      rawDocumentTypes.length > 0
        ? rawDocumentTypes
        : incoming.map(() => null),
    );
    if ("error" in parsedDocumentTypes) {
      return errorResponse(parsedDocumentTypes.error, 400);
    }

    const documentSetError = validateProcurementDocumentSet(
      method.activity_type,
      parsedDocumentTypes.value,
    );
    if (documentSetError) {
      return errorResponse(documentSetError.error, 400);
    }

    const uploadedPaths: string[] = [];
    const documents: {
      storagePath: string;
      fileName: string;
      mimeType: string;
      sizeBytes: number;
      sha256: string;
      procurementDocumentType: ProcurementDocumentType | null;
    }[] = [];

    if (incoming.length > 0) {
      try {
        await ensureReceiptBucket(admin);
      } catch (bucketError) {
        console.error("Failed to prepare private storage for procurement.", {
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

      for (const [index, file] of incoming.entries()) {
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
          console.error("Failed to upload procurement supporting document.", {
            message: uploadError.message,
          });
          await cleanupUploadedFiles(admin, uploadedPaths);
          return errorResponse(
            "Failed to upload a supporting document. No record was saved.",
            500,
          );
        }

        uploadedPaths.push(storagePath);
        documents.push({
          storagePath,
          fileName: file.name.slice(0, 200),
          mimeType: file.type,
          sizeBytes: file.size,
          sha256,
          procurementDocumentType: parsedDocumentTypes.value[index] ?? null,
        });
      }
    }

    const { data: saved, error: saveError } = await admin.rpc(
      "record_procurement_method",
      {
        p_barangay: barangay,
        p_project_id: method.project_id,
        p_bid_id: method.bid_id,
        p_award_id: method.award_id,
        p_method_description: method.method_description,
        p_activity_type: method.activity_type,
        p_recorded_by: user.id,
        p_storage_paths: documents.map((document) => document.storagePath),
        p_file_names: documents.map((document) => document.fileName),
        p_mime_types: documents.map((document) => document.mimeType),
        p_size_bytes: documents.map((document) => document.sizeBytes),
        p_sha256: documents.map((document) => document.sha256),
        p_document_types: documents.map(
          (document) => document.procurementDocumentType,
        ),
      },
    );

    if (saveError || !saved) {
      if (saveError) {
        console.error("Failed to save procurement method record.", {
          code: saveError.code,
        });
      }

      const cleaned = await cleanupUploadedFiles(admin, uploadedPaths);
      const mapped = saveError
        ? procurementMethodWriteError(saveError)
        : { error: "Failed to save the procurement method record.", status: 500 };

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
      procurement_method?: Record<string, unknown>;
      documents?: Record<string, unknown>[];
    };

    return NextResponse.json(
      {
        data: {
          ...(result.procurement_method ?? {}),
          documents: Array.isArray(result.documents)
            ? result.documents
            : [],
        },
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("Unexpected procurement method save failure.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return errorResponse("Internal server error.", 500);
  }
}
