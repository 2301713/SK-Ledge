export const COA_AUDIT_SUPPORT_KIND = "coa_audit_support";
export const COA_AUDIT_REVIEWER_ROLE = "COA";

/** Matches the existing expense_audits read policy: COA and Admin only. */
export const COA_AUDIT_SUPPORT_VIEW_ROLES = ["COA", "Admin"] as const;

export function auditEvidenceWriteError(error: {
  code?: string;
  message?: string;
}): { error: string; status: number } {
  const message = error.message ?? "";

  if (message.includes("COA_AUDIT_SUPPORT_INVALID_REQUEST")) {
    return { error: "Invalid audit review request.", status: 400 };
  }
  if (message.includes("COA_AUDIT_SUPPORT_EXPENSE_NOT_FOUND")) {
    return { error: "Voucher not found.", status: 404 };
  }
  if (message.includes("COA_AUDIT_SUPPORT_EXPENSE_VOIDED")) {
    return { error: "Voided vouchers cannot be audited.", status: 409 };
  }
  if (message.includes("COA_AUDIT_SUPPORT_REVIEW_NOT_FOUND")) {
    return { error: "The audit review was not found.", status: 400 };
  }
  if (message.includes("COA_AUDIT_SUPPORT_EXPENSE_MISMATCH")) {
    return {
      error: "The document must belong to the same expense as the audit review.",
      status: 400,
    };
  }
  if (message.includes("COA_AUDIT_SUPPORT_ACTOR_NOT_AUTHORIZED")) {
    return {
      error:
        "Forbidden. Only an approved COA auditor may attach audit review documents.",
      status: 403,
    };
  }
  if (message.includes("COA_AUDIT_SUPPORT_INVALID_STORAGE_PATH")) {
    return {
      error: "The supporting document path is not valid for the uploader.",
      status: 400,
    };
  }
  if (message.includes("COA_AUDIT_SUPPORT_INVALID_DOCUMENTS")) {
    return {
      error: "The audit review document details are not valid. Try again.",
      status: 400,
    };
  }
  if (message.includes("COA_AUDIT_SUPPORT_IMMUTABLE")) {
    return {
      error: "Saved audit review documents cannot be changed or removed.",
      status: 409,
    };
  }

  if (error.code === "23505") {
    return {
      error: "This document was already attached to this audit review.",
      status: 409,
    };
  }
  if (error.code === "23514") {
    return {
      error:
        "One or more audit review document fields are not valid. Check the values and try again.",
      status: 400,
    };
  }
  if (error.code === "23503") {
    return {
      error: "The audit review, voucher, or uploader profile was not found.",
      status: 400,
    };
  }

  return { error: "Failed to save the audit review documents.", status: 500 };
}
