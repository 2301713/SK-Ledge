export const ABYIP_BUDGET_SUPPORT_KIND = "abyip_budget_support";
export const ALLOCATION_SUPPORT_KIND = "allocation_support";
export const BUDGET_EVIDENCE_PARENT_TYPES = ["abyip", "allocation"] as const;
export type BudgetEvidenceParentType =
  (typeof BUDGET_EVIDENCE_PARENT_TYPES)[number];

export const BUDGET_EVIDENCE_UPLOAD_ROLES: Record<
  BudgetEvidenceParentType,
  string
> = {
  abyip: "SK_Chairperson",
  allocation: "SK_Treasurer",
};

export const BUDGET_EVIDENCE_VIEW_ROLES = [
  "Admin",
  "COA",
  "SK_Federation",
  "SK_Chairperson",
  "SK_Treasurer",
] as const;

export const BUDGET_EVIDENCE_BARANGAY_ROLES = [
  "SK_Chairperson",
  "SK_Treasurer",
] as const;

export const EVIDENCE_LABEL_MAX = 200;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const TX_HASH_RE = /^0x[0-9a-fA-F]{64}$/;

const readText = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

export const isBudgetEvidenceParentType = (
  value: unknown,
): value is BudgetEvidenceParentType =>
  typeof value === "string" &&
  (BUDGET_EVIDENCE_PARENT_TYPES as readonly string[]).includes(value);

export const isEvidenceUuid = (value: string): boolean => UUID_RE.test(value);

export interface ValidatedBudgetEvidenceTarget {
  parent_type: BudgetEvidenceParentType;
  parent_id: string;
}

export type EvidenceTargetValidationResult =
  | { error: string }
  | { value: ValidatedBudgetEvidenceTarget };

/** Validates the parent type and id used by list and upload requests. */
export function validateBudgetEvidenceTarget(
  payload: Record<string, unknown>,
): EvidenceTargetValidationResult {
  const parentType = readText(payload.parent_type);
  if (!isBudgetEvidenceParentType(parentType)) {
    return { error: "Invalid parent record type. Use abyip or allocation." };
  }

  const parentId = readText(payload.parent_id);
  if (!UUID_RE.test(parentId)) {
    return { error: "A valid parent record reference is required." };
  }

  return { value: { parent_type: parentType, parent_id: parentId } };
}

export interface ValidatedBudgetEvidenceUpload {
  parent_type: BudgetEvidenceParentType;
  parent_id: string;
  label: string | null;
  contract_address: string | null;
  blockchain_tx_hash: string | null;
  blockchain_record_id: number | null;
}

export type EvidenceUploadValidationResult =
  | { error: string }
  | { value: ValidatedBudgetEvidenceUpload };

/**
 * Validates a budget or allocation evidence attachment. The Allocation
 * ledger identity is checked again against the stored Allocation row and the
 * active contract before any file is uploaded.
 */
export function validateBudgetEvidenceUpload(
  payload: Record<string, unknown>,
): EvidenceUploadValidationResult {
  const target = validateBudgetEvidenceTarget(payload);
  if ("error" in target) return target;

  const rawLabel = readText(payload.label);
  if (rawLabel.length > EVIDENCE_LABEL_MAX) {
    return {
      error: `The document label must be ${EVIDENCE_LABEL_MAX} characters or fewer.`,
    };
  }
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(rawLabel)) {
    return { error: "The document label must not contain control characters." };
  }

  if (target.value.parent_type === "abyip") {
    if (
      readText(payload.contract_address) ||
      readText(payload.blockchain_tx_hash) ||
      readText(payload.blockchain_record_id)
    ) {
      return {
        error: "Ledger identity fields are only valid for allocation evidence.",
      };
    }

    return {
      value: {
        parent_type: "abyip",
        parent_id: target.value.parent_id,
        label: rawLabel || null,
        contract_address: null,
        blockchain_tx_hash: null,
        blockchain_record_id: null,
      },
    };
  }

  const contractAddress = readText(payload.contract_address);
  if (!ADDRESS_RE.test(contractAddress)) {
    return { error: "A valid contract address is required for allocation evidence." };
  }

  const txHash = readText(payload.blockchain_tx_hash);
  if (!TX_HASH_RE.test(txHash)) {
    return {
      error: "A valid blockchain transaction hash is required for allocation evidence.",
    };
  }

  const rawRecordId = readText(payload.blockchain_record_id);
  if (!/^\d+$/.test(rawRecordId)) {
    return {
      error: "A valid blockchain record id is required for allocation evidence.",
    };
  }
  const recordId = Number(rawRecordId);
  if (!Number.isSafeInteger(recordId) || recordId <= 0) {
    return {
      error: "A valid blockchain record id is required for allocation evidence.",
    };
  }

  return {
    value: {
      parent_type: "allocation",
      parent_id: target.value.parent_id,
      label: rawLabel || null,
      contract_address: contractAddress,
      blockchain_tx_hash: txHash.toLowerCase(),
      blockchain_record_id: recordId,
    },
  };
}

export function budgetEvidenceWriteError(error: {
  code?: string;
  message?: string;
}): { error: string; status: number } {
  const message = error.message ?? "";

  if (message.includes("BUDGET_EVIDENCE_INVALID_REQUEST")) {
    return { error: "Invalid evidence request.", status: 400 };
  }
  if (message.includes("BUDGET_EVIDENCE_PARENT_NOT_FOUND")) {
    return {
      error: "The selected parent record was not found.",
      status: 400,
    };
  }
  if (message.includes("BUDGET_EVIDENCE_PARENT_BARANGAY_MISMATCH")) {
    return {
      error:
        "You may only attach evidence to a record in your own barangay.",
      status: 403,
    };
  }
  if (message.includes("BUDGET_EVIDENCE_ALLOCATION_UNVERIFIED")) {
    return {
      error: "The allocation ledger identity could not be verified.",
      status: 400,
    };
  }
  if (message.includes("BUDGET_EVIDENCE_ACTOR_NOT_AUTHORIZED")) {
    return {
      error:
        "Forbidden. Only an approved SK Chairperson may attach ABYIP budget evidence, and only an approved SK Treasurer may attach allocation evidence.",
      status: 403,
    };
  }
  if (message.includes("BUDGET_EVIDENCE_INVALID_STORAGE_PATH")) {
    return {
      error: "The supporting document path is not valid for the uploader.",
      status: 400,
    };
  }
  if (message.includes("BUDGET_EVIDENCE_INVALID_DOCUMENTS")) {
    return {
      error: "The supporting document details are not valid. Try again.",
      status: 400,
    };
  }

  if (error.code === "23505") {
    return {
      error: "This document was already attached to this record.",
      status: 409,
    };
  }
  if (error.code === "23514") {
    return {
      error: "One or more evidence fields are not valid. Check the values and try again.",
      status: 400,
    };
  }
  if (error.code === "23503") {
    return {
      error: "The parent record or uploader profile was not found.",
      status: 400,
    };
  }

  return { error: "Failed to save the budget or allocation evidence.", status: 500 };
}
