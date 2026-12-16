import { describe, expect, it } from "vitest";
import {
  expensePaymentDetailsWriteError,
  hasExpenseDetailFields,
  validateExpenseDetailsPayload,
} from "./expenseDetails";

const opts = { today: "2026-12-16" };

describe("validateExpenseDetailsPayload", () => {
  it("accepts a valid expense date and omits optional payment details", () => {
    const result = validateExpenseDetailsPayload(
      { expense_date: "2026-12-01" },
      opts,
    );

    expect(result).toEqual({
      value: {
        expense_date: "2026-12-01",
        payment_date: null,
        payment_reference: null,
      },
    });
  });

  it("accepts supplied payment date and trims the reference", () => {
    const result = validateExpenseDetailsPayload(
      {
        expense_date: "2026-12-01",
        payment_date: "2026-12-16",
        payment_reference: "  Check No. 001234  ",
      },
      opts,
    );

    expect(result).toEqual({
      value: {
        expense_date: "2026-12-01",
        payment_date: "2026-12-16",
        payment_reference: "Check No. 001234",
      },
    });
  });

  it("treats blank optional values as omitted", () => {
    const result = validateExpenseDetailsPayload(
      { expense_date: "2026-12-01", payment_date: "", payment_reference: "   " },
      opts,
    );

    expect("value" in result && result.value.payment_date).toBeNull();
    expect("value" in result && result.value.payment_reference).toBeNull();
  });

  it.each([
    ["missing", undefined, /required/i],
    ["malformed", "12-01-2026", /YYYY-MM-DD/],
    ["not a real date", "2026-02-30", /real calendar date/i],
    ["in the future", "2026-12-17", /cannot be in the future/i],
    ["non-string", 20261201, /required/i],
  ])("rejects an expense date that is %s", (_label, expense_date, pattern) => {
    const result = validateExpenseDetailsPayload({ expense_date }, opts);
    expect("error" in result && result.error).toMatch(pattern);
  });

  it.each([
    ["malformed", "2026/12/05", /YYYY-MM-DD/],
    ["not a real date", "2026-02-30", /real calendar date/i],
    ["in the future", "2026-12-17", /cannot be in the future/i],
  ])("rejects a payment date that is %s", (_label, payment_date, pattern) => {
    const result = validateExpenseDetailsPayload(
      { expense_date: "2026-12-01", payment_date },
      opts,
    );
    expect("error" in result && result.error).toMatch(pattern);
  });

  it("rejects non-string, overlong, and multi-line references", () => {
    const expense_date = "2026-12-01";

    const nonString = validateExpenseDetailsPayload(
      { expense_date, payment_reference: 42 },
      opts,
    );
    expect("error" in nonString && nonString.error).toContain("must be text");

    const overlong = validateExpenseDetailsPayload(
      { expense_date, payment_reference: "x".repeat(121) },
      opts,
    );
    expect("error" in overlong && overlong.error).toContain("120 characters");

    const multiline = validateExpenseDetailsPayload(
      { expense_date, payment_reference: "Check\n001" },
      opts,
    );
    expect("error" in multiline && multiline.error).toContain("single line");
  });
});

describe("hasExpenseDetailFields", () => {
  it("detects supplied expense-only fields", () => {
    expect(hasExpenseDetailFields({})).toBe(false);
    expect(hasExpenseDetailFields({ expense_date: null })).toBe(false);
    expect(hasExpenseDetailFields({ payment_date: "2026-12-01" })).toBe(true);
    expect(hasExpenseDetailFields({ payment_reference: "Check 1" })).toBe(true);
  });
});

describe("expensePaymentDetailsWriteError", () => {
  it("maps constraint and duplicate errors", () => {
    expect(expensePaymentDetailsWriteError({ code: "23514" }).status).toBe(400);
    expect(expensePaymentDetailsWriteError({ code: "23503" }).status).toBe(400);
    expect(expensePaymentDetailsWriteError({ code: "23505" }).status).toBe(409);
    expect(
      expensePaymentDetailsWriteError({
        message: "EXPENSE_DETAIL_DATE_IN_FUTURE",
      }).status,
    ).toBe(400);
    expect(expensePaymentDetailsWriteError({ code: "XX000" }).status).toBe(500);
  });
});
