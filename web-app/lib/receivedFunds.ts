import { parsePesoInput } from "./money";

export const RECEIVED_FUND_DOCUMENT_KIND = "funds_received_support";
export const RECEIVED_FUND_SOURCE_MAX = 500;
export const RECEIVED_FUND_VIEW_ROLES = [
  "Admin",
  "COA",
  "SK_Federation",
  "SK_Chairperson",
  "SK_Treasurer",
] as const;
export const RECEIVED_FUND_BARANGAY_ROLES = [
  "SK_Chairperson",
  "SK_Treasurer",
] as const;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MANILA_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Manila",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const readText = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

export function manilaToday(now: Date = new Date()): string {
  return MANILA_DATE.format(now);
}

export interface ValidatedReceivedFund {
  received_date: string;
  source: string;
  amount_centavos: number;
  project_id: number | null;
  abyip_ppa_id: string | null;
}

export type ReceivedFundValidationResult =
  | { error: string }
  | { value: ValidatedReceivedFund };

function parseReceivedDate(
  value: unknown,
  today: string,
): { value: string } | { error: string } {
  if (typeof value !== "string" || value.trim().length === 0) {
    return { error: "A received date is required." };
  }

  const date = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { error: "Received date must use YYYY-MM-DD." };
  }

  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== date
  ) {
    return { error: "Enter a real calendar date for the received date." };
  }

  if (date > today) {
    return { error: "The received date cannot be in the future." };
  }

  return { value: date };
}

function parseAmount(value: unknown): { value: number } | { error: string } {
  const raw =
    typeof value === "string"
      ? value
      : typeof value === "number" && Number.isFinite(value)
        ? String(value)
        : "";

  const parsed = parsePesoInput(raw);
  if (!parsed.ok) {
    return { error: parsed.error };
  }

  if (!Number.isFinite(parsed.centavos) || parsed.centavos <= 0) {
    return { error: "The amount must be a finite number greater than zero." };
  }

  return { value: parsed.centavos };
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

  if (!/^\d+$/.test(raw)) {
    return { error: "Related project reference must be a positive whole number." };
  }

  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    return { error: "Related project reference must be a positive whole number." };
  }

  return { value: parsed };
}

function parseOptionalPlanId(
  value: unknown,
): { value: string | null } | { error: string } {
  if (value === undefined || value === null || value === "") {
    return { value: null };
  }

  const raw = typeof value === "string" ? value.trim() : "";
  if (!UUID_RE.test(raw)) {
    return { error: "Related ABYIP PPA reference must be a valid plan reference." };
  }

  return { value: raw };
}

export function validateReceivedFundPayload(
  payload: Record<string, unknown>,
  options: { today?: string } = {},
): ReceivedFundValidationResult {
  const today = options.today ?? manilaToday();

  const receivedDate = parseReceivedDate(payload.received_date, today);
  if ("error" in receivedDate) return receivedDate;

  if (payload.source !== undefined && payload.source !== null && typeof payload.source !== "string") {
    return { error: "Source must be text." };
  }

  const source = readText(payload.source);
  if (source.length === 0) {
    return { error: "The source of the funds is required." };
  }
  if (source.length > RECEIVED_FUND_SOURCE_MAX) {
    return {
      error: `The source must be ${RECEIVED_FUND_SOURCE_MAX} characters or fewer.`,
    };
  }

  const amount = parseAmount(payload.amount);
  if ("error" in amount) return amount;

  const project = parseOptionalProjectId(payload.project_id);
  if ("error" in project) return project;

  const ppa = parseOptionalPlanId(payload.abyip_ppa_id);
  if ("error" in ppa) return ppa;

  return {
    value: {
      received_date: receivedDate.value,
      source,
      amount_centavos: amount.value,
      project_id: project.value,
      abyip_ppa_id: ppa.value,
    },
  };
}

export function sumReceivedFundAmounts(
  entries: readonly { amount_centavos?: unknown }[],
): number {
  return entries.reduce((total, entry) => {
    const amount = Number(entry.amount_centavos);
    return total + (Number.isFinite(amount) && amount > 0 ? Math.trunc(amount) : 0);
  }, 0);
}

export function receivedFundWriteError(error: {
  code?: string;
  message?: string;
}): { error: string; status: number } {
  const message = error.message ?? "";

  if (message.includes("RECEIVED_FUND_DATE_IN_FUTURE")) {
    return { error: "The received date cannot be in the future.", status: 400 };
  }
  if (message.includes("RECEIVED_FUND_PROJECT_NOT_FOUND")) {
    return { error: "The selected project was not found.", status: 400 };
  }
  if (message.includes("RECEIVED_FUND_PROJECT_BARANGAY_MISMATCH")) {
    return {
      error: "You may only link a project from your own barangay.",
      status: 403,
    };
  }
  if (message.includes("RECEIVED_FUND_PPA_NOT_FOUND")) {
    return { error: "The selected ABYIP PPA was not found.", status: 400 };
  }
  if (message.includes("RECEIVED_FUND_PPA_BARANGAY_MISMATCH")) {
    return {
      error: "You may only link an ABYIP PPA from your own barangay.",
      status: 403,
    };
  }
  if (message.includes("RECEIVED_FUND_PROJECT_PPA_MISMATCH")) {
    return {
      error: "The selected ABYIP PPA does not match the project's plan link.",
      status: 400,
    };
  }
  if (message.includes("RECEIVED_FUND_RECORDER_NOT_AUTHORIZED")) {
    return {
      error: "Forbidden. Only an approved SK Treasurer may record received funds.",
      status: 403,
    };
  }
  if (message.includes("RECEIVED_FUND_INVALID_STORAGE_PATH")) {
    return {
      error: "The supporting document path is not valid for the recording user.",
      status: 400,
    };
  }

  if (error.code === "23514") {
    return {
      error: "One or more received-fund fields are not valid. Check the values and try again.",
      status: 400,
    };
  }
  if (error.code === "23503") {
    return {
      error: "A linked project, plan, or recorder profile was not found.",
      status: 400,
    };
  }
  if (error.code === "23505") {
    return {
      error: "This supporting document was already saved. Try uploading it again.",
      status: 409,
    };
  }

  return { error: "Failed to save the received-fund record.", status: 500 };
}
