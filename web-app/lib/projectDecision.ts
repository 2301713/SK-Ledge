export const PROJECT_DECISION_OUTCOMES = ["Approved", "Rejected"] as const;
export type ProjectDecisionOutcome = (typeof PROJECT_DECISION_OUTCOMES)[number];

export const MEETING_MINUTES_KIND = "meeting_minutes";
export const RESOLUTION_KIND = "resolution";

export const PROJECT_DECISION_DOCUMENT_KINDS = [
  MEETING_MINUTES_KIND,
  RESOLUTION_KIND,
] as const;

export const PROJECT_LINKED_DOCUMENT_KINDS = [
  ...PROJECT_DECISION_DOCUMENT_KINDS,
  "project_approval",
] as const;

export const RESOLUTION_NUMBER_MAX = 120;
export const PREPARER_NAME_MAX = 200;
export const PREPARER_ROLE_MAX = 200;
export const DECISION_REMARKS_MAX = 1000;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isProjectDecisionDocumentKind = (
  value: string | null | undefined,
): boolean =>
  (PROJECT_DECISION_DOCUMENT_KINDS as readonly string[]).includes(value ?? "");

export const isProjectLinkedDocumentKind = (
  value: string | null | undefined,
): boolean =>
  (PROJECT_LINKED_DOCUMENT_KINDS as readonly string[]).includes(value ?? "");

export const isUuid = (value: string): boolean => UUID_RE.test(value);

const readText = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

export const parseDecisionDate = (value: unknown): string | null => {
  if (typeof value !== "string" || value.trim().length === 0) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
};

export interface ValidatedProjectDecision {
  outcome: ProjectDecisionOutcome;
  meetingDate: string;
  resolutionNumber: string;
  resolutionDate: string;
  preparerName: string;
  preparerRole: string;
  chairpersonApprovedAt: string;
  remarks: string;
  minutesDocumentId: string;
  resolutionDocumentId: string;
}

export type DecisionValidationResult =
  | { error: string }
  | { value: ValidatedProjectDecision };

/**
 * Validates the decision fields shared by the approval API and the UI.
 * The Chairperson account and recorder are never taken from this payload;
 * the API derives them from the authenticated session.
 */
export function validateProjectDecisionPayload(
  action: string,
  payload: Record<string, unknown>,
): DecisionValidationResult {
  const expectedOutcome: ProjectDecisionOutcome | null =
    action === "approve"
      ? "Approved"
      : action === "reject"
        ? "Rejected"
        : null;

  if (!expectedOutcome) {
    return { error: "Invalid decision action." };
  }

  const outcome = readText(payload.outcome);
  if (!(PROJECT_DECISION_OUTCOMES as readonly string[]).includes(outcome)) {
    return {
      error: "The collective decision outcome must be Approved or Rejected.",
    };
  }

  if (outcome !== expectedOutcome) {
    return {
      error: "The decision outcome does not match the submitted action.",
    };
  }

  const meetingDate = parseDecisionDate(payload.meeting_date);
  if (!meetingDate) {
    return { error: "A valid meeting date is required." };
  }

  const resolutionNumber = readText(payload.resolution_number);
  if (
    resolutionNumber.length === 0 ||
    resolutionNumber.length > RESOLUTION_NUMBER_MAX
  ) {
    return {
      error: `A resolution number is required and must be ${RESOLUTION_NUMBER_MAX} characters or fewer.`,
    };
  }

  const resolutionDate = parseDecisionDate(payload.resolution_date);
  if (!resolutionDate) {
    return { error: "A valid resolution date is required." };
  }

  const preparerName = readText(payload.preparer_name);
  if (preparerName.length === 0 || preparerName.length > PREPARER_NAME_MAX) {
    return {
      error: `The preparer name is required and must be ${PREPARER_NAME_MAX} characters or fewer.`,
    };
  }

  const preparerRole = readText(payload.preparer_role);
  if (preparerRole.length === 0 || preparerRole.length > PREPARER_ROLE_MAX) {
    return {
      error: `The preparer role or title is required and must be ${PREPARER_ROLE_MAX} characters or fewer.`,
    };
  }

  const chairpersonApprovedAt = parseDecisionDate(
    payload.chairperson_approval_date,
  );
  if (!chairpersonApprovedAt) {
    return {
      error: "A valid Chairperson document-approval date is required.",
    };
  }

  const remarks =
    outcome === "Approved"
      ? readText(payload.approval_remarks)
      : readText(payload.rejection_reason);
  if (remarks.length === 0 || remarks.length > DECISION_REMARKS_MAX) {
    return {
      error:
        outcome === "Approved"
          ? `Approval remarks are required and must be ${DECISION_REMARKS_MAX} characters or fewer.`
          : `A rejection reason is required and must be ${DECISION_REMARKS_MAX} characters or fewer.`,
    };
  }

  const minutesDocumentId = readText(payload.minutes_document_id);
  if (!isUuid(minutesDocumentId)) {
    return { error: "A valid meeting minutes document reference is required." };
  }

  const resolutionDocumentId = readText(payload.resolution_document_id);
  if (!isUuid(resolutionDocumentId)) {
    return { error: "A valid resolution document reference is required." };
  }

  if (minutesDocumentId === resolutionDocumentId) {
    return {
      error: "The meeting minutes and resolution must be different files.",
    };
  }

  return {
    value: {
      outcome: outcome as ProjectDecisionOutcome,
      meetingDate,
      resolutionNumber,
      resolutionDate,
      preparerName,
      preparerRole,
      chairpersonApprovedAt,
      remarks,
      minutesDocumentId,
      resolutionDocumentId,
    },
  };
}
