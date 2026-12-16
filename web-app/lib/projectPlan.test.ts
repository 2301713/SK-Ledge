import { describe, expect, it } from "vitest";
import {
  planTotal,
  planWriteError,
  validateAbyipPpaPayload,
  validateBudgetYearAgainstPlan,
  validateCbydpObjectivePayload,
  validateProjectCreatePayload,
  validateProjectLinkUpdatePayload,
} from "./projectPlan";

const OBJECTIVE_ID = "11111111-1111-4111-8111-111111111111";

const validCbydp = {
  youth_development_concern: "Youth education",
  objective: "Increase youth participation in learning programs",
  performance_indicator: "At least 100 youth trained",
  target_start_year: "2024",
  target_end_year: "2026",
  ps_budget: "1000",
  mooe_budget: "2500.50",
  co_budget: "500",
  responsible_office: "SK Council",
};

const validAbyip = {
  reference_code: "ABYIP / Code-001",
  title: "Youth Learning Camp",
  description: "Three-day learning camp",
  expected_result: "Youth complete the camp",
  performance_indicator: "80% completion",
  implementation_period: "Summer 2025",
  budget_year: "2025",
  ps_budget: "2000",
  mooe_budget: "3000",
  co_budget: "1000",
  responsible_office: "SK Council",
  cbydp_objective_id: OBJECTIVE_ID,
};

describe("validateCbydpObjectivePayload", () => {
  it("accepts the fields from the interview notes and a multi-year target", () => {
    const result = validateCbydpObjectivePayload(validCbydp);

    expect("value" in result && result.value).toMatchObject({
      youth_development_concern: "Youth education",
      target_start_year: 2024,
      target_end_year: 2026,
      ps_budget: 1000,
      mooe_budget: 2500.5,
      co_budget: 500,
    });
  });

  it("rejects a reversed target period", () => {
    const result = validateCbydpObjectivePayload({
      ...validCbydp,
      target_start_year: "2026",
      target_end_year: "2024",
    });

    expect(result).toEqual({
      error:
        "Target end year must be the same as or later than the target start year.",
    });
  });

  it.each([
    [{ youth_development_concern: "" }, "Youth development concern"],
    [{ objective: " " }, "Objective"],
    [{ target_start_year: "1999" }, "Target start year"],
    [{ target_end_year: "2101" }, "Target end year"],
    [{ mooe_budget: "-1" }, "MOOE budget"],
  ])("rejects invalid CBYDP field %o", (override, message) => {
    const result = validateCbydpObjectivePayload({
      ...validCbydp,
      ...override,
    });

    expect("error" in result && result.error).toContain(message);
  });
});

describe("validateAbyipPpaPayload", () => {
  it("accepts a free-text reference code and an optional CBYDP objective", () => {
    const result = validateAbyipPpaPayload(validAbyip);

    expect("value" in result && result.value).toMatchObject({
      reference_code: "ABYIP / Code-001",
      budget_year: 2025,
      cbydp_objective_id: OBJECTIVE_ID,
    });
  });

  it("does not require a CBYDP objective relationship", () => {
    const result = validateAbyipPpaPayload({
      ...validAbyip,
      cbydp_objective_id: "",
    });

    expect("value" in result && result.value.cbydp_objective_id).toBeNull();
  });

  it.each([
    [{ reference_code: "" }, "Reference code"],
    [{ title: "" }, "PPA title"],
    [{ budget_year: "not-a-year" }, "Budget Year"],
    [{ cbydp_objective_id: "not-a-uuid" }, "Related CBYDP objective"],
    [{ ps_budget: "-10" }, "PS budget"],
  ])("rejects invalid ABYIP field %o", (override, message) => {
    const result = validateAbyipPpaPayload({ ...validAbyip, ...override });

    expect("error" in result && result.error).toContain(message);
  });
});

describe("budget year rules", () => {
  it("requires the project Budget Year to match the ABYIP PPA year", () => {
    expect(
      validateBudgetYearAgainstPlan({ fiscalYear: 2025, ppaBudgetYear: 2026 }),
    ).toBe("Budget Year must match the selected ABYIP PPA year.");
  });

  it("allows a year inside a multi-year CBYDP objective period", () => {
    expect(
      validateBudgetYearAgainstPlan({
        fiscalYear: 2025,
        ppaBudgetYear: 2025,
        cbydpStartYear: 2024,
        cbydpEndYear: 2026,
      }),
    ).toBeNull();
  });

  it("rejects a year outside the CBYDP objective period", () => {
    expect(
      validateBudgetYearAgainstPlan({
        fiscalYear: 2027,
        ppaBudgetYear: 2027,
        cbydpStartYear: 2024,
        cbydpEndYear: 2026,
      }),
    ).toBe("Budget Year must fall within the linked CBYDP objective period.");
  });

  it("does not require a CBYDP period when the PPA has no linked objective", () => {
    expect(
      validateBudgetYearAgainstPlan({
        fiscalYear: 2030,
        ppaBudgetYear: 2030,
        cbydpStartYear: null,
        cbydpEndYear: null,
      }),
    ).toBeNull();
  });
});

describe("project payload validation", () => {
  it("keeps the plan link optional for legacy-style projects", () => {
    const result = validateProjectCreatePayload({
      name: "Legacy Project",
      category: "Education",
      budget: 1000,
      fiscal_year: 2026,
      abyip_ppa_id: null,
    });

    expect("value" in result && result.value.abyip_ppa_id).toBeNull();
  });

  it("rejects an invalid plan reference id", () => {
    const result = validateProjectCreatePayload({
      name: "Project",
      category: "Education",
      budget: 1000,
      fiscal_year: 2026,
      abyip_ppa_id: "bad",
    });

    expect("error" in result && result.error).toContain(
      "ABYIP PPA reference",
    );
  });

  it("validates the link update payload", () => {
    const result = validateProjectLinkUpdatePayload({
      fiscal_year: "2030",
      abyip_ppa_id: OBJECTIVE_ID,
    });

    expect(result).toEqual({
      value: { fiscal_year: 2030, abyip_ppa_id: OBJECTIVE_ID },
    });
  });
});

describe("plan helpers", () => {
  it("derives the total from PS + MOOE + CO", () => {
    expect(planTotal("1000", "2500.50", "500")).toBe(4000.5);
  });

  it.each([
    ["ABYIP_PPA_NOT_FOUND", 400],
    ["ABYIP_PPA_BARANGAY_MISMATCH", 403],
    ["BUDGET_YEAR_MISMATCH", 400],
    ["BUDGET_YEAR_OUTSIDE_CBYDP_PERIOD", 400],
    ["ABYIP_OUTSIDE_CBYDP_PERIOD", 400],
    ["CBYDP_OBJECTIVE_NOT_FOUND", 400],
    ["CBYDP_OBJECTIVE_BARANGAY_MISMATCH", 403],
    ["CBYDP_OBJECTIVE_HAS_CONFLICTING_PPAS", 409],
  ])("maps database marker %s to status %i", (message, status) => {
    expect(planWriteError({ code: "P0001", message })?.status).toBe(status);
  });
});
