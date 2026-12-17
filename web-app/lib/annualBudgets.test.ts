import { describe, expect, it } from "vitest";
import {
  annualBudgetWriteError,
  validateAnnualBudgetPayload,
} from "@/lib/annualBudgets";

const PPA_ID = "22222222-2222-4222-8222-222222222222";

const validPayload = () => ({
  budget_year: "2026",
  total_amount: "1,250,000.50",
  approval_body: "Sangguniang Bayan",
  approval_decision: "Recorded as approved by the user",
  approval_date: "2026-12-01",
  approval_notes: "Resolution copy attached.",
  line_items: JSON.stringify([
    { abyip_ppa_id: PPA_ID, project_id: "7", amount: "50000.25" },
    { abyip_ppa_id: null, project_id: "9", amount: "1000" },
  ]),
});

describe("validateAnnualBudgetPayload", () => {
  it("accepts a valid Annual Budget payload and line items", () => {
    const result = validateAnnualBudgetPayload(validPayload(), {
      today: "2026-12-17",
    });

    expect("error" in result).toBe(false);
    if ("error" in result) return;
    expect(result.value).toMatchObject({
      budget_year: 2026,
      total_amount_centavos: 125000050,
      approval_body: "Sangguniang Bayan",
      approval_decision: "Recorded as approved by the user",
      approval_date: "2026-12-01",
      approval_notes: "Resolution copy attached.",
    });
    expect(result.value.line_items).toEqual([
      { abyip_ppa_id: PPA_ID, project_id: 7, amount_centavos: 5000025 },
      { abyip_ppa_id: null, project_id: 9, amount_centavos: 100000 },
    ]);
  });

  it("allows omitted approval details and a PPA-only line item", () => {
    const result = validateAnnualBudgetPayload(
      {
        budget_year: 2026,
        total_amount: "1000",
        line_items: [{ abyip_ppa_id: PPA_ID, amount: "1000" }],
      },
      { today: "2026-12-17" },
    );

    expect("error" in result).toBe(false);
    if ("error" in result) return;
    expect(result.value.approval_body).toBeNull();
    expect(result.value.approval_decision).toBeNull();
    expect(result.value.approval_date).toBeNull();
    expect(result.value.approval_notes).toBeNull();
  });

  it.each([
    ["missing year", { budget_year: "" }, "whole year"],
    ["year too early", { budget_year: "1999" }, "whole year"],
    ["year too late", { budget_year: "2101" }, "whole year"],
    ["fractional year", { budget_year: "2026.5" }, "whole year"],
    ["empty total", { total_amount: "" }, "Enter an amount"],
    ["zero total", { total_amount: "0" }, "greater than zero"],
    ["negative total", { total_amount: "-10" }, "digits only"],
    ["too many decimals", { total_amount: "10.123" }, "two decimal"],
    ["non-numeric total", { total_amount: "abc" }, "digits only"],
    ["invalid approval date", { approval_date: "2026-02-30" }, "real calendar date"],
    ["future approval date", { approval_date: "2026-12-18" }, "future"],
    ["bad approval date format", { approval_date: "12/01/2026" }, "YYYY-MM-DD"],
    ["long approval body", { approval_body: "x".repeat(201) }, "200 characters"],
    ["long approval decision", { approval_decision: "x".repeat(501) }, "500 characters"],
    ["long approval notes", { approval_notes: "x".repeat(1001) }, "1000 characters"],
  ])("rejects %s", (_label, override, message) => {
    const result = validateAnnualBudgetPayload(
      { ...validPayload(), ...override },
      { today: "2026-12-17" },
    );

    expect("error" in result).toBe(true);
    if ("error" in result) {
      expect(result.error.toLowerCase()).toContain(message.toLowerCase());
    }
  });

  it.each([
    ["missing list", "", "JSON list"],
    ["empty list", "[]", "At least one budget line item"],
    ["not a list", "{}", "At least one budget line item"],
    ["no link", JSON.stringify([{ amount: "100" }]), "must link to an ABYIP PPA or a project"],
    ["invalid PPA uuid", JSON.stringify([{ abyip_ppa_id: "not-a-uuid", amount: "100" }]), "valid plan reference"],
    ["invalid project", JSON.stringify([{ project_id: "abc", amount: "100" }]), "positive whole number"],
    ["zero amount", JSON.stringify([{ project_id: "7", amount: "0" }]), "greater than zero"],
    ["too many items", JSON.stringify(Array.from({ length: 201 }, () => ({ project_id: "7", amount: "1" }))), "up to 200"],
  ])("rejects line items: %s", (_label, lineItems, message) => {
    const result = validateAnnualBudgetPayload(
      { ...validPayload(), line_items: lineItems },
      { today: "2026-12-17" },
    );

    expect("error" in result).toBe(true);
    if ("error" in result) {
      expect(result.error.toLowerCase()).toContain(message.toLowerCase());
    }
  });

  it("maps trigger and constraint errors to clear responses", () => {
    expect(
      annualBudgetWriteError({
        message: "ANNUAL_BUDGET_DUPLICATE_YEAR",
      }),
    ).toEqual({
      error: "An Annual Budget for this barangay and budget year already exists.",
      status: 409,
    });
    expect(
      annualBudgetWriteError({
        message: "ANNUAL_BUDGET_PPA_BARANGAY_MISMATCH",
      }).status,
    ).toBe(403);
    expect(
      annualBudgetWriteError({
        message: "ANNUAL_BUDGET_PROJECT_PPA_MISMATCH",
      }).status,
    ).toBe(400);
    expect(annualBudgetWriteError({ code: "23505" }).status).toBe(409);
    expect(annualBudgetWriteError({ code: "23514" }).status).toBe(400);
    expect(annualBudgetWriteError({ code: "XX000" }).status).toBe(500);
  });
});
