import { parsePesoInput } from "./money";

export const ANNUAL_BUDGET_SUPPORT_KIND = "annual_budget_support";
export const ANNUAL_BUDGET_WRITER_ROLE = "SK_Treasurer";
export const ANNUAL_BUDGET_VIEW_ROLES = [
  "Admin",
  "COA",
  "SK_Federation",
  "SK_Chairperson",
  "SK_Treasurer",
] as const;
export const ANNUAL_BUDGET_BARANGAY_ROLES = [
  "SK_Chairperson",
  "SK_Treasurer",
] as const;

export const ANNUAL_BUDGET_YEAR_MIN = 2000;
export const ANNUAL_BUDGET_YEAR_MAX = 2100;
export const ANNUAL_BUDGET_LINE_ITEMS_MAX = 200;
export const ANNUAL_BUDGET_APPROVAL_BODY_MAX = 200;
export const ANNUAL_BUDGET_APPROVAL_DECISION_MAX = 500;
export const ANNUAL_BUDGET_APPROVAL_NOTES_MAX = 1000;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTROL_CHARACTERS_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

const MANILA_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Manila",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const readText = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

export const isAnnualBudgetUuid = (value: unknown): value is string =>
  typeof value === "string" && UUID_RE.test(value.trim());

export function manilaToday(now: Date = new Date()): string {
  return MANILA_DATE.format(now);
}

export interface AnnualBudgetLineItemInput {
  abyip_ppa_id: string | null;
  project_id: number | null;
  amount_centavos: number;
}

export interface ValidatedAnnualBudget {
  budget_year: number;
  total_amount_centavos: number;
  approval_body: string | null;
  approval_decision: string | null;
  approval_date: string | null;
  approval_notes: string | null;
  line_items: AnnualBudgetLineItemInput[];
}

export type AnnualBudgetValidationResult =
  | { error: string }
  | { value: ValidatedAnnualBudget };

function parseBudgetYear(value: unknown): { value: number } | { error: string } {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim().length > 0
        ? Number(value.trim())
        : Number.NaN;

  if (
    !Number.isInteger(parsed) ||
    parsed < ANNUAL_BUDGET_YEAR_MIN ||
    parsed > ANNUAL_BUDGET_YEAR_MAX
  ) {
    return {
      error: `Budget Year must be a whole year from ${ANNUAL_BUDGET_YEAR_MIN} to ${ANNUAL_BUDGET_YEAR_MAX}.`,
    };
  }

  return { value: parsed };
}

function parseAmount(value: unknown, label: string): { value: number } | { error: string } {
  const raw =
    typeof value === "string"
      ? value
      : typeof value === "number" && Number.isFinite(value)
        ? String(value)
        : "";

  const parsed = parsePesoInput(raw);
  if (!parsed.ok) {
    return { error: `${label}: ${parsed.error}` };
  }

  if (!Number.isFinite(parsed.centavos) || parsed.centavos <= 0) {
    return { error: `${label} must be a finite number greater than zero.` };
  }

  return { value: parsed.centavos };
}

function parseOptionalText(
  value: unknown,
  label: string,
  maxLength: number,
): { value: string | null } | { error: string } {
  if (value === undefined || value === null) return { value: null };
  if (typeof value !== "string") {
    return { error: `${label} must be text.` };
  }

  const text = value.trim();
  if (text.length === 0) return { value: null };
  if (text.length > maxLength) {
    return { error: `${label} must be ${maxLength} characters or fewer.` };
  }
  if (CONTROL_CHARACTERS_RE.test(text)) {
    return { error: `${label} must not contain control characters.` };
  }

  return { value: text };
}

function parseApprovalDate(
  value: unknown,
  today: string,
): { value: string | null } | { error: string } {
  if (value === undefined || value === null) return { value: null };
  if (typeof value !== "string") {
    return { error: "Approval date must use YYYY-MM-DD." };
  }

  const date = value.trim();
  if (date.length === 0) return { value: null };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { error: "Approval date must use YYYY-MM-DD." };
  }

  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== date
  ) {
    return { error: "Enter a real calendar date for the approval date." };
  }

  if (date > today) {
    return { error: "The approval date cannot be in the future." };
  }

  return { value: date };
}

function parseOptionalPlanId(
  value: unknown,
): { value: string | null } | { error: string } {
  if (value === undefined || value === null || value === "") {
    return { value: null };
  }
  if (!isAnnualBudgetUuid(value)) {
    return { error: "Related ABYIP PPA must be a valid plan reference." };
  }
  return { value: (value as string).trim() };
}

function parseOptionalProjectId(
  value: unknown,
): { value: number | null } | { error: string } {
  if (value === undefined || value === null || value === "") {
    return { value: null };
  }

  const raw =
    typeof value === "number"
      ? String(value)
      : typeof value === "string"
        ? value.trim()
        : "";

  if (!/^[1-9]\d*$/.test(raw)) {
    return { error: "Related project must be a positive whole number." };
  }

  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    return { error: "Related project must be a positive whole number." };
  }

  return { value: parsed };
}

function parseLineItems(raw: unknown): { value: AnnualBudgetLineItemInput[] } | { error: string } {
  let list: unknown = raw;
  if (typeof raw === "string") {
    try {
      list = JSON.parse(raw);
    } catch {
      return { error: "Line items must be a valid JSON list." };
    }
  }

  if (!Array.isArray(list)) {
    return { error: "At least one budget line item is required." };
  }
  if (list.length === 0) {
    return { error: "At least one budget line item is required." };
  }
  if (list.length > ANNUAL_BUDGET_LINE_ITEMS_MAX) {
    return {
      error: `You can add up to ${ANNUAL_BUDGET_LINE_ITEMS_MAX} budget line items.`,
    };
  }

  const parsedItems: AnnualBudgetLineItemInput[] = [];
  for (let index = 0; index < list.length; index += 1) {
    const rawItem = list[index];
    if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem)) {
      return { error: `Line item ${index + 1} is not valid.` };
    }
    const item = rawItem as Record<string, unknown>;

    const ppa = parseOptionalPlanId(item.abyip_ppa_id);
    if ("error" in ppa) {
      return { error: `Line item ${index + 1}: ${ppa.error}` };
    }

    const project = parseOptionalProjectId(item.project_id);
    if ("error" in project) {
      return { error: `Line item ${index + 1}: ${project.error}` };
    }

    if (ppa.value === null && project.value === null) {
      return {
        error: `Line item ${index + 1} must link to an ABYIP PPA or a project.`,
      };
    }

    const amount = parseAmount(item.amount, `Line item ${index + 1} amount`);
    if ("error" in amount) return amount;

    parsedItems.push({
      abyip_ppa_id: ppa.value,
      project_id: project.value,
      amount_centavos: amount.value,
    });
  }

  return { value: parsedItems };
}

export function validateAnnualBudgetPayload(
  payload: Record<string, unknown>,
  options: { today?: string } = {},
): AnnualBudgetValidationResult {
  const today = options.today ?? manilaToday();

  const budgetYear = parseBudgetYear(payload.budget_year);
  if ("error" in budgetYear) return budgetYear;

  const total = parseAmount(payload.total_amount, "Total amount");
  if ("error" in total) return total;

  const approvalBody = parseOptionalText(
    payload.approval_body,
    "Approving body",
    ANNUAL_BUDGET_APPROVAL_BODY_MAX,
  );
  if ("error" in approvalBody) return approvalBody;

  const approvalDecision = parseOptionalText(
    payload.approval_decision,
    "Approval decision",
    ANNUAL_BUDGET_APPROVAL_DECISION_MAX,
  );
  if ("error" in approvalDecision) return approvalDecision;

  const approvalDate = parseApprovalDate(payload.approval_date, today);
  if ("error" in approvalDate) return approvalDate;

  const approvalNotes = parseOptionalText(
    payload.approval_notes,
    "Approval notes",
    ANNUAL_BUDGET_APPROVAL_NOTES_MAX,
  );
  if ("error" in approvalNotes) return approvalNotes;

  const lineItems = parseLineItems(payload.line_items);
  if ("error" in lineItems) return lineItems;

  return {
    value: {
      budget_year: budgetYear.value,
      total_amount_centavos: total.value,
      approval_body: approvalBody.value,
      approval_decision: approvalDecision.value,
      approval_date: approvalDate.value,
      approval_notes: approvalNotes.value,
      line_items: lineItems.value,
    },
  };
}

export function annualBudgetWriteError(error: {
  code?: string;
  message?: string;
}): { error: string; status: number } {
  const message = error.message ?? "";

  if (message.includes("ANNUAL_BUDGET_RECORDER_NOT_AUTHORIZED")) {
    return {
      error: "Forbidden. Only an approved SK Treasurer may record the Annual Budget.",
      status: 403,
    };
  }
  if (message.includes("ANNUAL_BUDGET_DUPLICATE_YEAR")) {
    return {
      error: "An Annual Budget for this barangay and budget year already exists.",
      status: 409,
    };
  }
  if (message.includes("ANNUAL_BUDGET_APPROVAL_DATE_IN_FUTURE")) {
    return { error: "The approval date cannot be in the future.", status: 400 };
  }
  if (message.includes("ANNUAL_BUDGET_INVALID_YEAR")) {
    return { error: "Budget Year is not valid.", status: 400 };
  }
  if (message.includes("ANNUAL_BUDGET_INVALID_AMOUNT")) {
    return {
      error: "Amounts must be valid PHP amounts greater than zero.",
      status: 400,
    };
  }
  if (message.includes("ANNUAL_BUDGET_INVALID_LINE_ITEMS")) {
    return {
      error: "One or more budget line items are not valid.",
      status: 400,
    };
  }
  if (message.includes("ANNUAL_BUDGET_LINE_LINK_REQUIRED")) {
    return {
      error: "Each budget line item must link to an ABYIP PPA or a project.",
      status: 400,
    };
  }
  if (message.includes("ANNUAL_BUDGET_PPA_NOT_FOUND")) {
    return { error: "A selected ABYIP PPA was not found.", status: 400 };
  }
  if (message.includes("ANNUAL_BUDGET_PPA_BARANGAY_MISMATCH")) {
    return {
      error: "You may only link an ABYIP PPA from your own barangay.",
      status: 403,
    };
  }
  if (message.includes("ANNUAL_BUDGET_PPA_YEAR_MISMATCH")) {
    return {
      error: "A linked ABYIP PPA must match the Annual Budget year.",
      status: 400,
    };
  }
  if (message.includes("ANNUAL_BUDGET_PROJECT_NOT_FOUND")) {
    return { error: "A selected project was not found.", status: 400 };
  }
  if (message.includes("ANNUAL_BUDGET_PROJECT_BARANGAY_MISMATCH")) {
    return {
      error: "You may only link a project from your own barangay.",
      status: 403,
    };
  }
  if (message.includes("ANNUAL_BUDGET_PROJECT_YEAR_MISMATCH")) {
    return {
      error: "A linked project must match the Annual Budget year.",
      status: 400,
    };
  }
  if (message.includes("ANNUAL_BUDGET_PROJECT_PPA_MISMATCH")) {
    return {
      error: "The selected ABYIP PPA does not match the project's plan link.",
      status: 400,
    };
  }
  if (message.includes("ANNUAL_BUDGET_INVALID_STORAGE_PATH")) {
    return {
      error: "The supporting document path is not valid for the recording user.",
      status: 400,
    };
  }
  if (message.includes("ANNUAL_BUDGET_INVALID_DOCUMENTS")) {
    return {
      error: "Attach between 1 and 5 valid supporting documents.",
      status: 400,
    };
  }
  if (message.includes("ANNUAL_BUDGET_INVALID_REQUEST")) {
    return { error: "Invalid Annual Budget request.", status: 400 };
  }

  if (error.code === "23505") {
    return {
      error:
        "This Annual Budget or supporting document already exists. Check the budget year and attached files.",
      status: 409,
    };
  }
  if (error.code === "23514") {
    return {
      error: "One or more Annual Budget fields are not valid. Check the values and try again.",
      status: 400,
    };
  }
  if (error.code === "23503") {
    return {
      error: "A linked PPA, project, or recorder profile was not found.",
      status: 400,
    };
  }

  return { error: "Failed to save the Annual Budget.", status: 500 };
}
