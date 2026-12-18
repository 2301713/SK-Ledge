export const PROCUREMENT_SUPPORT_DOCUMENT_KIND = "procurement_support";
export const PROCUREMENT_METHOD_DESCRIPTION_MAX = 1000;
export const DIRECT_ACQUISITION_GOODS = "direct_acquisition_goods";
export const PROCUREMENT_ACTIVITY_TYPES = [DIRECT_ACQUISITION_GOODS] as const;
export type ProcurementActivityType =
  (typeof PROCUREMENT_ACTIVITY_TYPES)[number];
export type ProcurementDocumentType =
  | "business_permit"
  | "dti_registration"
  | "cor";
export const REQUIRED_SUPPLIER_DOCUMENT_TYPES = [
  "business_permit",
  "dti_registration",
  "cor",
] as const satisfies readonly ProcurementDocumentType[];
export const SUPPLIER_DOCUMENT_LABELS: Record<
  ProcurementDocumentType,
  string
> = {
  business_permit: "Business Permit",
  dti_registration: "DTI Registration",
  cor: "Certificate of Registration (COR)",
};
export const PROCUREMENT_RECORDER_ROLE = "SK_Chairperson";
export const PROCUREMENT_VIEW_ROLES = [
  "Admin",
  "COA",
  "SK_Federation",
  "SK_Chairperson",
  "SK_Treasurer",
] as const;
export const PROCUREMENT_BARANGAY_ROLES = [
  "SK_Chairperson",
  "SK_Treasurer",
] as const;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const readText = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

export interface ValidatedProcurementMethod {
  project_id: number;
  method_description: string;
  activity_type: ProcurementActivityType | null;
  bid_id: string | null;
  award_id: string | null;
}

export type ProcurementMethodValidationResult =
  | { error: string }
  | { value: ValidatedProcurementMethod };

function parseProjectId(value: unknown): { value: number } | { error: string } {
  const raw =
    typeof value === "number" && Number.isSafeInteger(value)
      ? String(value)
      : typeof value === "string"
        ? value.trim()
        : "";

  if (!/^\d+$/.test(raw)) {
    return { error: "A valid project reference is required." };
  }

  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    return { error: "A valid project reference is required." };
  }

  return { value: parsed };
}

function parseOptionalReference(
  value: unknown,
  label: string,
): { value: string | null } | { error: string } {
  if (value === undefined || value === null || value === "") {
    return { value: null };
  }

  const raw = typeof value === "string" ? value.trim() : "";
  if (raw.length === 0) return { value: null };

  if (!UUID_RE.test(raw)) {
    return { error: `The ${label} reference is not valid.` };
  }

  return { value: raw };
}

/**
 * Validates the free-text procurement method and its optional project, bid,
 * and award links. No official method list is assumed.
 */
export function validateProcurementMethodPayload(
  payload: Record<string, unknown>,
): ProcurementMethodValidationResult {
  const project = parseProjectId(payload.project_id);
  if ("error" in project) return project;

  if (
    payload.method_description !== undefined &&
    payload.method_description !== null &&
    typeof payload.method_description !== "string"
  ) {
    return { error: "Procurement method must be text." };
  }

  const description = readText(payload.method_description);
  if (description.length === 0) {
    return { error: "A procurement method description is required." };
  }
  if (description.length > PROCUREMENT_METHOD_DESCRIPTION_MAX) {
    return {
      error: `The procurement method description must be ${PROCUREMENT_METHOD_DESCRIPTION_MAX} characters or fewer.`,
    };
  }
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(description)) {
    return {
      error: "The procurement method description must not contain control characters.",
    };
  }

  if (
    payload.activity_type !== undefined &&
    payload.activity_type !== null &&
    typeof payload.activity_type !== "string"
  ) {
    return { error: "Procurement activity type must be text." };
  }

  const rawActivityType = readText(payload.activity_type);
  let activityType: ProcurementActivityType | null = null;
  if (rawActivityType.length > 0) {
    if (
      !(PROCUREMENT_ACTIVITY_TYPES as readonly string[]).includes(
        rawActivityType,
      )
    ) {
      return { error: "The procurement activity type is not valid." };
    }
    activityType = rawActivityType as ProcurementActivityType;
  }

  const bid = parseOptionalReference(payload.bid_id, "bid");
  if ("error" in bid) return bid;

  const award = parseOptionalReference(payload.award_id, "award");
  if ("error" in award) return award;

  return {
    value: {
      project_id: project.value,
      method_description: description,
      activity_type: activityType,
      bid_id: bid.value,
      award_id: award.value,
    },
  };
}

/**
 * Parses the optional supplier-document type aligned to each attached file.
 * Blank values represent generic supporting documents.
 */
export function parseProcurementDocumentTypes(
  values: unknown[],
):
  | { value: (ProcurementDocumentType | null)[] }
  | { error: string } {
  const parsed: (ProcurementDocumentType | null)[] = [];

  for (const value of values) {
    if (value === undefined || value === null || value === "") {
      parsed.push(null);
      continue;
    }

    const raw = typeof value === "string" ? value.trim() : "";
    if (raw.length === 0) {
      parsed.push(null);
      continue;
    }

    if (
      !(REQUIRED_SUPPLIER_DOCUMENT_TYPES as readonly string[]).includes(raw)
    ) {
      return {
        error:
          "The supplier document type is not valid. Choose Business Permit, DTI Registration, or Certificate of Registration (COR).",
      };
    }
    parsed.push(raw as ProcurementDocumentType);
  }

  return { value: parsed };
}

/**
 * Enforces the confirmed per-purchase supplier-document checklist only for an
 * explicitly identified Direct Acquisition — Purchase of Goods record.
 */
export function validateProcurementDocumentSet(
  activityType: ProcurementActivityType | null,
  documentTypes: (ProcurementDocumentType | null)[],
): { error: string } | null {
  const typed = documentTypes.filter(
    (value): value is ProcurementDocumentType => value !== null,
  );

  if (activityType !== DIRECT_ACQUISITION_GOODS) {
    if (typed.length > 0) {
      return {
        error:
          "Supplier document types apply only to Direct Acquisition — Purchase of Goods.",
      };
    }
    return null;
  }

  const seen = new Set<ProcurementDocumentType>();
  for (const type of typed) {
    if (seen.has(type)) {
      return {
        error: `Attach only one ${SUPPLIER_DOCUMENT_LABELS[type]} file for this purchase.`,
      };
    }
    seen.add(type);
  }

  const missing = REQUIRED_SUPPLIER_DOCUMENT_TYPES.filter(
    (type) => !seen.has(type),
  );
  if (missing.length > 0) {
    return {
      error: `Attach all required supplier documents for this purchase: ${missing
        .map((type) => SUPPLIER_DOCUMENT_LABELS[type])
        .join(", ")} missing.`,
    };
  }

  return null;
}

export function procurementMethodWriteError(error: {
  code?: string;
  message?: string;
}): { error: string; status: number } {
  const message = error.message ?? "";

  if (message.includes("PROCUREMENT_METHOD_PROJECT_NOT_FOUND")) {
    return { error: "The selected project was not found.", status: 400 };
  }
  if (message.includes("PROCUREMENT_METHOD_PROJECT_BARANGAY_MISMATCH")) {
    return {
      error: "You may only record a procurement method for a project in your own barangay.",
      status: 403,
    };
  }
  if (message.includes("PROCUREMENT_METHOD_BID_NOT_FOUND")) {
    return { error: "The selected bid was not found.", status: 400 };
  }
  if (message.includes("PROCUREMENT_METHOD_BID_PROJECT_MISMATCH")) {
    return {
      error: "The selected bid does not belong to this project.",
      status: 400,
    };
  }
  if (message.includes("PROCUREMENT_METHOD_AWARD_NOT_FOUND")) {
    return { error: "The selected award was not found.", status: 400 };
  }
  if (message.includes("PROCUREMENT_METHOD_AWARD_PROJECT_MISMATCH")) {
    return {
      error: "The selected award does not belong to this project.",
      status: 400,
    };
  }
  if (message.includes("PROCUREMENT_METHOD_RECORDER_NOT_AUTHORIZED")) {
    return {
      error:
        "Forbidden. Only an approved SK Chairperson may record a procurement method.",
      status: 403,
    };
  }
  if (message.includes("PROCUREMENT_METHOD_INVALID_STORAGE_PATH")) {
    return {
      error: "The supporting document path is not valid for the recording user.",
      status: 400,
    };
  }
  if (message.includes("PROCUREMENT_METHOD_INVALID_DOCUMENTS")) {
    return {
      error: "The supporting document details are not valid. Try again.",
      status: 400,
    };
  }
  if (message.includes("PROCUREMENT_METHOD_INVALID_ACTIVITY_TYPE")) {
    return { error: "The procurement activity type is not valid.", status: 400 };
  }
  if (message.includes("PROCUREMENT_METHOD_INVALID_DOCUMENT_TYPE")) {
    return {
      error:
        "A supplier document type is not valid. Choose Business Permit, DTI Registration, or Certificate of Registration (COR).",
      status: 400,
    };
  }
  if (message.includes("PROCUREMENT_METHOD_DUPLICATE_DOCUMENT_TYPE")) {
    return {
      error: "Attach only one file for each supplier document type.",
      status: 400,
    };
  }
  if (message.includes("PROCUREMENT_METHOD_SUPPLIER_DOCUMENTS_NOT_ALLOWED")) {
    return {
      error:
        "Supplier document types apply only to Direct Acquisition — Purchase of Goods.",
      status: 400,
    };
  }
  if (message.includes("PROCUREMENT_METHOD_REQUIRED_DOCUMENTS_MISSING")) {
    return {
      error:
        "Attach the Business Permit, DTI Registration, and Certificate of Registration (COR) for this purchase.",
      status: 400,
    };
  }

  if (error.code === "23514") {
    return {
      error:
        "One or more procurement method fields are not valid. Check the values and try again.",
      status: 400,
    };
  }
  if (error.code === "23503") {
    return {
      error: "A linked project, bid, award, or recorder profile was not found.",
      status: 400,
    };
  }
  if (error.code === "23505") {
    return {
      error:
        "A conflicting procurement record blocked the save. Existing records were not changed; try again.",
      status: 409,
    };
  }

  return { error: "Failed to save the procurement method record.", status: 500 };
}
