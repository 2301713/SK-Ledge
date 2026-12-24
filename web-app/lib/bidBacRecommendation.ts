export const BAC_RECOMMENDATION_DOCUMENT_KIND = "bac_recommendation";

export const BAC_AUTHOR_NAME_MAX = 200;
export const BAC_AUTHOR_ROLE_MAX = 200;
export const BAC_REMARKS_MAX = 1000;

export const BAC_RECOMMENDATION_DISCLAIMER =
  "The BAC makes its recommendation outside SK-Ledge. SK-Ledge stores the signed file and entered attribution, but does not verify the BAC's actions, signatures, or legal compliance.";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

const readText = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

export const isBidUuid = (value: string): boolean => UUID_RE.test(value);

export interface ValidatedBacRecommendation {
  bacAuthorName: string;
  bacAuthorRole: string;
  recommendationRemarks: string | null;
}

export type BacRecommendationValidationResult =
  | { error: string }
  | { value: ValidatedBacRecommendation };

/**
 * Validates BAC attribution and optional recommendation details submitted by
 * the Chairperson. The recording user is derived from the server session, not
 * from this payload.
 */
export function validateBacRecommendationPayload(
  payload: Record<string, unknown>,
): BacRecommendationValidationResult {
  const rawName = payload.bac_author_name;
  if (rawName !== undefined && rawName !== null && typeof rawName !== "string") {
    return { error: "The BAC author name must be text." };
  }
  const bacAuthorName = readText(rawName);
  if (
    bacAuthorName.length === 0 ||
    bacAuthorName.length > BAC_AUTHOR_NAME_MAX ||
    CONTROL_CHARS_RE.test(bacAuthorName)
  ) {
    return {
      error: `A valid BAC author name is required and must be ${BAC_AUTHOR_NAME_MAX} characters or fewer.`,
    };
  }

  const rawRole = payload.bac_author_role;
  if (rawRole !== undefined && rawRole !== null && typeof rawRole !== "string") {
    return { error: "The BAC role must be text." };
  }
  const bacAuthorRole = readText(rawRole);
  if (
    bacAuthorRole.length === 0 ||
    bacAuthorRole.length > BAC_AUTHOR_ROLE_MAX ||
    CONTROL_CHARS_RE.test(bacAuthorRole)
  ) {
    return {
      error: `A valid BAC role or designation is required and must be ${BAC_AUTHOR_ROLE_MAX} characters or fewer.`,
    };
  }

  const rawRemarks = payload.recommendation_remarks;
  if (
    rawRemarks !== undefined &&
    rawRemarks !== null &&
    typeof rawRemarks !== "string"
  ) {
    return { error: "Recommendation remarks must be text." };
  }
  const recommendationRemarks = readText(rawRemarks);
  if (
    recommendationRemarks.length > BAC_REMARKS_MAX ||
    CONTROL_CHARS_RE.test(recommendationRemarks)
  ) {
    return {
      error: `Recommendation remarks must be ${BAC_REMARKS_MAX} characters or fewer.`,
    };
  }

  return {
    value: {
      bacAuthorName,
      bacAuthorRole,
      recommendationRemarks: recommendationRemarks || null,
    },
  };
}

export function bacRecommendationWriteError(error: {
  code?: string;
  message?: string;
}): { error: string; status: number } {
  const message = error.message ?? "";

  if (message.includes("BAC_RECOMMENDATION_RECORDER_NOT_AUTHORIZED")) {
    return {
      error:
        "Forbidden. Only an approved SK Chairperson may record a BAC recommendation.",
      status: 403,
    };
  }
  if (message.includes("BAC_RECOMMENDATION_BID_NOT_FOUND")) {
    return { error: "The selected bid was not found.", status: 404 };
  }
  if (message.includes("BAC_RECOMMENDATION_PROJECT_NOT_FOUND")) {
    return { error: "The project for this bid was not found.", status: 404 };
  }
  if (message.includes("BAC_RECOMMENDATION_PROJECT_NOT_APPROVED")) {
    return {
      error:
        "A BAC recommendation can be recorded only for a project with a recorded Approved SK Council decision.",
      status: 409,
    };
  }
  if (message.includes("BAC_RECOMMENDATION_BID_NOT_PENDING")) {
    return {
      error:
        "Only a pending or already recommended bid can receive a BAC recommendation.",
      status: 409,
    };
  }
  if (message.includes("BAC_RECOMMENDATION_ALREADY_RECORDED")) {
    return {
      error: "A BAC recommendation is already recorded for this bid.",
      status: 409,
    };
  }
  if (message.includes("BAC_RECOMMENDATION_BARANGAY_MISMATCH")) {
    return {
      error: "The project belongs to a different barangay.",
      status: 403,
    };
  }
  if (message.includes("BAC_RECOMMENDATION_INVALID_STORAGE_PATH")) {
    return {
      error: "The recommendation document path is not valid for this bid.",
      status: 400,
    };
  }
  if (message.includes("BAC_RECOMMENDATION_INVALID_FIELDS")) {
    return {
      error: "The BAC recommendation details are not valid. Check the values and try again.",
      status: 400,
    };
  }
  if (message.includes("BAC_RECOMMENDATION_INVALID_DOCUMENT")) {
    return {
      error: "The recommendation document details are not valid. Try again.",
      status: 400,
    };
  }

  if (error.code === "23514") {
    return {
      error: "One or more BAC recommendation fields are not valid.",
      status: 400,
    };
  }
  if (error.code === "23503") {
    return {
      error: "A linked bid, project, document, or recorder profile was not found.",
      status: 400,
    };
  }
  if (error.code === "23505") {
    return {
      error: "A BAC recommendation is already recorded for this bid.",
      status: 409,
    };
  }

  return { error: "Failed to save the BAC recommendation.", status: 500 };
}
