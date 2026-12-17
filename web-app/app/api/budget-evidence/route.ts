import { createHash, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { canonicalizeBarangay } from "@/lib/batangasBarangays";
import {
  budgetEvidenceWriteError,
  isEvidenceUuid,
  validateBudgetEvidenceTarget,
  validateBudgetEvidenceUpload,
  ABYIP_BUDGET_SUPPORT_KIND,
  ALLOCATION_SUPPORT_KIND,
  BUDGET_EVIDENCE_UPLOAD_ROLES,
} from "@/lib/budgetEvidence";
import {
  RECEIPT_BUCKET,
  RECEIPT_MAX_BYTES,
  RECEIPT_MAX_FILES,
  RECEIPT_MIME_TYPES,
  sanitizeReceiptFileName,
  validateReceiptFile,
} from "@/lib/receipts";
import {
  requireApprovedBudgetEvidenceUploader,
  requireApprovedBudgetEvidenceViewer,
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

const parentBarangay = (row: Record<string, unknown>) =>
  canonicalizeBarangay(String(row.barangay ?? "")) ||
  String(row.barangay ?? "").trim();

async function loadParent(
  admin: SupabaseClient,
  parentType: "abyip" | "allocation",
  parentId: string,
): Promise<
  | { error: string; status: number }
  | { parent: Record<string, unknown>; barangay: string }
> {
  if (parentType === "abyip") {
    const { data: ppa, error } = await admin
      .from("abyip_ppas")
      .select(
        "id, barangay, reference_code, title, budget_year, ps_budget, mooe_budget, co_budget, total_budget",
      )
      .eq("id", parentId)
      .maybeSingle();

    if (error) {
      console.error("Failed to load ABYIP PPA for budget evidence.", {
        code: error.code,
      });
      return { error: "Failed to load the ABYIP PPA record.", status: 500 };
    }
    if (!ppa) {
      return { error: "ABYIP PPA record was not found.", status: 404 };
    }
    return { parent: ppa, barangay: parentBarangay(ppa) };
  }

  const { data: allocation, error } = await admin
    .from("allocations")
    .select(
              "id, barangay, purpose, amount, contract_address, blockchain_tx_hash, blockchain_record_id, created_at",
    )
    .eq("id", parentId)
    .maybeSingle();

  if (error) {
    console.error("Failed to load allocation for allocation evidence.", {
      code: error.code,
    });
    return { error: "Failed to load the Allocation record.", status: 500 };
  }
  if (!allocation) {
    return { error: "Allocation record was not found.", status: 404 };
  }
  return { parent: allocation, barangay: parentBarangay(allocation) };
}

async function cleanupUploadedFiles(
  admin: SupabaseClient,
  paths: string[],
): Promise<boolean> {
  if (paths.length === 0) return true;

  const { error } = await admin.storage.from(RECEIPT_BUCKET).remove(paths);
  if (error) {
    console.error("Failed to clean up budget/allocation evidence files.", {
      message: error.message,
    });
    return false;
  }
  return true;
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireApprovedBudgetEvidenceViewer();
    if ("error" in auth) return auth.error;

    const { admin, barangay } = auth;
    const target = validateBudgetEvidenceTarget({
      parent_type: req.nextUrl.searchParams.get("parent_type"),
      parent_id: req.nextUrl.searchParams.get("parent_id"),
    });
    if ("error" in target) {
      return errorResponse(target.error, 400);
    }

    const { parent_type: parentType, parent_id: parentId } = target.value;
    const loaded = await loadParent(admin, parentType, parentId);
    if ("error" in loaded) {
      return errorResponse(loaded.error, loaded.status);
    }

    if (barangay && loaded.barangay !== barangay) {
      return errorResponse(
        "Forbidden. The record belongs to a different barangay.",
        403,
      );
    }

    const linkColumn =
      parentType === "abyip" ? "abyip_ppa_id" : "allocation_id";
    const expectedKind =
      parentType === "abyip"
        ? ABYIP_BUDGET_SUPPORT_KIND
        : ALLOCATION_SUPPORT_KIND;

    const { data: documents, error: documentError } = await admin
      .from("documents")
      .select(
        "id, document_kind, evidence_label, file_name, mime_type, size_bytes, sha256, created_at",
      )
      .eq(linkColumn, parentId)
      .eq("document_kind", expectedKind)
      .order("created_at", { ascending: true });

    if (documentError) {
      console.error("Failed to load budget/allocation evidence documents.", {
        code: documentError.code,
      });
      return errorResponse(
        "Failed to load the supporting evidence documents.",
        500,
      );
    }

    return NextResponse.json({
      data: {
        parent_type: parentType,
        parent_id: parentId,
        parent: loaded.parent,
        documents: documents ?? [],
      },
    });
  } catch (error) {
    console.error("Unexpected budget/allocation evidence lookup failure.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return errorResponse("Internal server error.", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireApprovedBudgetEvidenceUploader();
    if ("error" in auth) return auth.error;

    const { admin, barangay, user } = auth;

    let formData: FormData;
    try {
      formData = await req.formData();
    } catch {
      return errorResponse("Request body must be multipart form data.", 400);
    }

    const validation = validateBudgetEvidenceUpload({
      parent_type: formData.get("parent_type"),
      parent_id: formData.get("parent_id"),
      label: formData.get("label"),
      contract_address: formData.get("contract_address"),
      blockchain_tx_hash: formData.get("blockchain_tx_hash"),
      blockchain_record_id: formData.get("blockchain_record_id"),
    });
    if ("error" in validation) {
      return errorResponse(validation.error, 400);
    }

    const upload = validation.value;

    if (
      auth.profile.role_type !== BUDGET_EVIDENCE_UPLOAD_ROLES[upload.parent_type]
    ) {
      return errorResponse(
        upload.parent_type === "abyip"
          ? "Forbidden. Only an approved SK Chairperson may attach ABYIP budget evidence."
          : "Forbidden. Only an approved SK Treasurer may attach allocation evidence.",
        403,
      );
    }

    const loaded = await loadParent(admin, upload.parent_type, upload.parent_id);
    if ("error" in loaded) {
      return errorResponse(loaded.error, loaded.status);
    }

    if (loaded.barangay !== barangay) {
      return errorResponse(
        "You may only attach evidence to a record in your own barangay.",
        403,
      );
    }

    if (upload.parent_type === "allocation") {
      const expectedContract = process.env.NEXT_PUBLIC_CONTRACT_ADDRESS?.trim();
      if (!expectedContract) {
        console.error("Budget evidence API is missing the contract address.");
        return errorResponse("Server contract configuration error.", 500);
      }

      const parent = loaded.parent;
      if (
        !parent.contract_address ||
        String(parent.contract_address).toLowerCase() !==
          expectedContract.toLowerCase()
      ) {
        return errorResponse(
          "The allocation was not recorded against the active contract.",
          400,
        );
      }

      if (
        String(upload.contract_address).toLowerCase() !==
        expectedContract.toLowerCase()
      ) {
        return errorResponse(
          "Contract address does not match this deployment.",
          400,
        );
      }

      if (
        !parent.blockchain_tx_hash ||
        String(parent.blockchain_tx_hash).toLowerCase() !==
          upload.blockchain_tx_hash ||
        parent.blockchain_record_id == null ||
        Number(parent.blockchain_record_id) !== upload.blockchain_record_id
      ) {
        return errorResponse(
          "The allocation ledger identity could not be verified for this record.",
          400,
        );
      }
    }

    const incoming = formData
      .getAll("files")
      .filter((entry): entry is File => entry instanceof File)
      .filter((file) => file.name.length > 0 || file.size > 0);

    if (incoming.length === 0) {
      return errorResponse(
        "Attach at least one supporting document.",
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

    const uploadedPaths: string[] = [];
    const documents: {
      storagePath: string;
      fileName: string;
      mimeType: string;
      sizeBytes: number;
      sha256: string;
    }[] = [];

    try {
      await ensureReceiptBucket(admin);
    } catch (bucketError) {
      console.error("Failed to prepare private storage for evidence.", {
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
        console.error("Failed to upload budget/allocation evidence.", {
          message: uploadError.message,
        });
        await cleanupUploadedFiles(admin, uploadedPaths);
        return errorResponse(
          "Failed to upload a supporting document. No evidence was saved.",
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
      });
    }

    const { data: saved, error: saveError } = await admin.rpc(
      "attach_budget_evidence",
      {
        p_parent_type: upload.parent_type,
        p_parent_id: upload.parent_id,
        p_contract_address:
          upload.parent_type === "allocation" ? upload.contract_address : null,
        p_blockchain_tx_hash:
          upload.parent_type === "allocation"
            ? upload.blockchain_tx_hash
            : null,
        p_blockchain_record_id:
          upload.parent_type === "allocation"
            ? upload.blockchain_record_id
            : null,
        p_label: upload.label,
        p_uploaded_by: user.id,
        p_storage_paths: documents.map((document) => document.storagePath),
        p_file_names: documents.map((document) => document.fileName),
        p_mime_types: documents.map((document) => document.mimeType),
        p_size_bytes: documents.map((document) => document.sizeBytes),
        p_sha256: documents.map((document) => document.sha256),
      },
    );

    if (saveError || !saved) {
      if (saveError) {
        console.error("Failed to save budget/allocation evidence.", {
          code: saveError.code,
        });
      }

      const cleaned = await cleanupUploadedFiles(admin, uploadedPaths);
      const mapped = saveError
        ? budgetEvidenceWriteError(saveError)
        : {
            error: "Failed to save the budget or allocation evidence.",
            status: 500,
          };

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
      parent_type?: string;
      parent_id?: string;
      documents?: Record<string, unknown>[];
    };

    return NextResponse.json(
      {
        data: {
          parent_type: result.parent_type ?? upload.parent_type,
          parent_id: result.parent_id ?? upload.parent_id,
          documents: Array.isArray(result.documents) ? result.documents : [],
        },
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("Unexpected budget/allocation evidence save failure.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return errorResponse("Internal server error.", 500);
  }
}
