/**
 * Validation for the off-chain expense date and optional payment details.
 *
 * These values are recorded information entered by the SK Treasurer. They are
 * separate from the blockchain transaction time and from the database
 * `expenses.created_at` timestamp, and they are never written to the contract.
 */

export const EXPENSE_PAYMENT_REFERENCE_MAX = 120;
export const EXPENSE_DETAIL_VIEW_ROLES = [
  "Admin",
  "COA",
  "SK_Federation",
  "SK_Chairperson",
  "SK_Treasurer",
] as const;

const MANILA_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Manila",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function manilaToday(now: Date = new Date()): string {
  return MANILA_DATE.format(now);
}

export interface ValidatedExpenseDetails {
  expense_date: string;
  payment_date: string | null;
  payment_reference: string | null;
}

export type ExpenseDetailsValidationResult =
  | { error: string }
  | { value: ValidatedExpenseDetails };

function parseDate(
  value: unknown,
  label: string,
  today: string,
): { value: string } | { error: string } {
  if (typeof value !== "string" || value.trim().length === 0) {
    return { error: `${label} is required.` };
  }

  const date = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { error: `${label} must use YYYY-MM-DD.` };
  }

  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== date
  ) {
    return { error: `Enter a real calendar date for the ${label.toLowerCase()}.` };
  }

  if (date > today) {
    return { error: `The ${label.toLowerCase()} cannot be in the future.` };
  }

  return { value: date };
}

function parseOptionalReference(
  value: unknown,
): { value: string | null } | { error: string } {
  if (value === undefined || value === null) {
    return { value: null };
  }

  if (typeof value !== "string") {
    return { error: "Payment reference must be text." };
  }

  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return { value: null };
  }

  if (trimmed.length > EXPENSE_PAYMENT_REFERENCE_MAX) {
    return {
      error: `Payment reference must be ${EXPENSE_PAYMENT_REFERENCE_MAX} characters or fewer.`,
    };
  }

  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    return { error: "Payment reference must be a single line of text." };
  }

  return { value: trimmed };
}

/**
 * Validates the expense date and optional payment date/reference from a
 * sync-record payload. Expense date is required; payment details are optional
 * and stay null when not supplied.
 */
export function validateExpenseDetailsPayload(
  payload: Record<string, unknown>,
  options: { today?: string } = {},
): ExpenseDetailsValidationResult {
  const today = options.today ?? manilaToday();

  const expenseDate = parseDate(payload.expense_date, "Expense date", today);
  if ("error" in expenseDate) return expenseDate;

  let paymentDate: string | null = null;
  if (
    payload.payment_date !== undefined &&
    payload.payment_date !== null &&
    !(typeof payload.payment_date === "string" && payload.payment_date.trim() === "")
  ) {
    const parsedPaymentDate = parseDate(
      payload.payment_date,
      "Payment date",
      today,
    );
    if ("error" in parsedPaymentDate) return parsedPaymentDate;
    paymentDate = parsedPaymentDate.value;
  }

  const reference = parseOptionalReference(payload.payment_reference);
  if ("error" in reference) return reference;

  return {
    value: {
      expense_date: expenseDate.value,
      payment_date: paymentDate,
      payment_reference: reference.value,
    },
  };
}

/** True when any expense-only detail field is present with a value. */
export function hasExpenseDetailFields(payload: Record<string, unknown>): boolean {
  return ["expense_date", "payment_date", "payment_reference"].some((field) => {
    const value = payload[field];
    return value !== undefined && value !== null && value !== "";
  });
}

export function expensePaymentDetailsWriteError(error: {
  code?: string;
  message?: string;
}): { error: string; status: number } {
  const message = error.message ?? "";

  if (message.includes("EXPENSE_DETAIL_DATE_IN_FUTURE")) {
    return { error: "Expense and payment dates cannot be in the future.", status: 400 };
  }
  if (error.code === "23514") {
    return {
      error: "One or more expense payment details are not valid. Check the values and try again.",
      status: 400,
    };
  }
  if (error.code === "23503") {
    return {
      error: "The expense or recording profile for the payment details was not found.",
      status: 400,
    };
  }
  if (error.code === "23505") {
    return {
      error: "Payment details for this expense were already saved.",
      status: 409,
    };
  }

  return { error: "Failed to save the expense payment details.", status: 500 };
}
