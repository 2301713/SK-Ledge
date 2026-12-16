/**
 * Shared validation for CBYDP/ABYIP plan references and project plan links.
 *
 * Field names come from SK-CHAIRMAN-1.md interview notes. No reference code
 * format or mandatory CBYDP relationship is assumed. The CBYDP objective link
 * on an ABYIP PPA is optional.
 */

export const PLAN_YEAR_MIN = 2000;
export const PLAN_YEAR_MAX = 2100;

export const REFERENCE_CODE_MAX = 120;
export const PLAN_TITLE_MAX = 500;
export const PLAN_TEXT_MAX = 2000;
export const PLAN_SHORT_TEXT_MAX = 500;
export const PLAN_OFFICE_MAX = 200;
export const PROJECT_NAME_MAX = 300;
export const PROJECT_CATEGORY_MAX = 200;
const MONEY_MAX = 9_999_999_999.99;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isPlanUuid = (value: string): boolean => UUID_RE.test(value);

export interface CbydpObjective {
  id: string;
  barangay: string;
  youth_development_concern: string;
  objective: string;
  performance_indicator: string | null;
  target_start_year: number;
  target_end_year: number;
  ps_budget: number;
  mooe_budget: number;
  co_budget: number;
  total_budget: number;
  responsible_office: string | null;
  created_by?: string | null;
  created_at?: string | null;
}

export interface AbyipPpa {
  id: string;
  barangay: string;
  reference_code: string;
  title: string;
  description: string | null;
  expected_result: string | null;
  performance_indicator: string | null;
  implementation_period: string | null;
  budget_year: number;
  ps_budget: number;
  mooe_budget: number;
  co_budget: number;
  total_budget: number;
  responsible_office: string | null;
  cbydp_objective_id: string | null;
  created_by?: string | null;
  created_at?: string | null;
}

export interface ValidatedCbydpObjective {
  youth_development_concern: string;
  objective: string;
  performance_indicator: string | null;
  target_start_year: number;
  target_end_year: number;
  ps_budget: number;
  mooe_budget: number;
  co_budget: number;
  responsible_office: string | null;
}

export interface ValidatedAbyipPpa {
  reference_code: string;
  title: string;
  description: string | null;
  expected_result: string | null;
  performance_indicator: string | null;
  implementation_period: string | null;
  budget_year: number;
  ps_budget: number;
  mooe_budget: number;
  co_budget: number;
  responsible_office: string | null;
  cbydp_objective_id: string | null;
}

export interface ValidatedProjectPlanPayload {
  name: string;
  category: string;
  budget: number;
  fiscal_year: number;
  abyip_ppa_id: string | null;
}

export interface ValidatedProjectLinkUpdate {
  fiscal_year: number;
  abyip_ppa_id: string | null;
}

const readText = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

function parseRequiredText(
  value: unknown,
  label: string,
  maxLength: number,
): { value: string } | { error: string } {
  if (value !== undefined && value !== null && typeof value !== "string") {
    return { error: `${label} must be text.` };
  }
  const text = readText(value);
  if (text.length === 0) {
    return { error: `${label} is required.` };
  }
  if (text.length > maxLength) {
    return { error: `${label} must be ${maxLength} characters or fewer.` };
  }
  return { value: text };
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
  return { value: text };
}

function parsePlanYear(
  value: unknown,
  label: string,
): { value: number } | { error: string } {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim().length > 0
        ? Number(value.trim())
        : Number.NaN;

  if (
    !Number.isInteger(parsed) ||
    parsed < PLAN_YEAR_MIN ||
    parsed > PLAN_YEAR_MAX
  ) {
    return {
      error: `${label} must be a whole year from ${PLAN_YEAR_MIN} to ${PLAN_YEAR_MAX}.`,
    };
  }
  return { value: parsed };
}

function parseMoney(
  value: unknown,
  label: string,
): { value: number } | { error: string } {
  if (value === undefined || value === null || value === "") {
    return { value: 0 };
  }
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim().length > 0
        ? Number(value.trim())
        : Number.NaN;

  if (!Number.isFinite(parsed) || parsed < 0 || parsed > MONEY_MAX) {
    return { error: `${label} must be a valid non-negative amount.` };
  }
  return { value: Math.round(parsed * 100) / 100 };
}

function parseOptionalUuid(
  value: unknown,
  label: string,
): { value: string | null } | { error: string } {
  if (value === undefined || value === null || value === "") {
    return { value: null };
  }
  if (typeof value !== "string" || !isPlanUuid(value.trim())) {
    return { error: `${label} must be a valid plan reference.` };
  }
  return { value: value.trim() };
}

export function planTotal(
  ps: number | string,
  mooe: number | string,
  co: number | string,
): number {
  const parse = (amount: number | string) => {
    const parsed = Number(amount);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const sum = parse(ps) + parse(mooe) + parse(co);
  return Math.round(sum * 100) / 100;
}

export type PlanValidationResult<T> = { error: string } | { value: T };

export function validateCbydpObjectivePayload(
  payload: Record<string, unknown>,
): PlanValidationResult<ValidatedCbydpObjective> {
  const concern = parseRequiredText(
    payload.youth_development_concern,
    "Youth development concern",
    PLAN_SHORT_TEXT_MAX,
  );
  if ("error" in concern) return concern;

  const objective = parseRequiredText(
    payload.objective,
    "Objective",
    PLAN_TEXT_MAX,
  );
  if ("error" in objective) return objective;

  const indicator = parseOptionalText(
    payload.performance_indicator,
    "Performance indicator",
    PLAN_TEXT_MAX,
  );
  if ("error" in indicator) return indicator;

  const startYear = parsePlanYear(
    payload.target_start_year,
    "Target start year",
  );
  if ("error" in startYear) return startYear;

  const endYear = parsePlanYear(payload.target_end_year, "Target end year");
  if ("error" in endYear) return endYear;

  if (startYear.value > endYear.value) {
    return {
      error: "Target end year must be the same as or later than the target start year.",
    };
  }

  const ps = parseMoney(payload.ps_budget, "PS budget");
  if ("error" in ps) return ps;
  const mooe = parseMoney(payload.mooe_budget, "MOOE budget");
  if ("error" in mooe) return mooe;
  const co = parseMoney(payload.co_budget, "CO budget");
  if ("error" in co) return co;

  const office = parseOptionalText(
    payload.responsible_office,
    "Responsible office",
    PLAN_OFFICE_MAX,
  );
  if ("error" in office) return office;

  return {
    value: {
      youth_development_concern: concern.value,
      objective: objective.value,
      performance_indicator: indicator.value,
      target_start_year: startYear.value,
      target_end_year: endYear.value,
      ps_budget: ps.value,
      mooe_budget: mooe.value,
      co_budget: co.value,
      responsible_office: office.value,
    },
  };
}

export function validateAbyipPpaPayload(
  payload: Record<string, unknown>,
): PlanValidationResult<ValidatedAbyipPpa> {
  const referenceCode = parseRequiredText(
    payload.reference_code,
    "Reference code",
    REFERENCE_CODE_MAX,
  );
  if ("error" in referenceCode) return referenceCode;

  const title = parseRequiredText(payload.title, "PPA title", PLAN_TITLE_MAX);
  if ("error" in title) return title;

  const description = parseOptionalText(
    payload.description,
    "Description",
    PLAN_TEXT_MAX,
  );
  if ("error" in description) return description;

  const expectedResult = parseOptionalText(
    payload.expected_result,
    "Expected result",
    PLAN_TEXT_MAX,
  );
  if ("error" in expectedResult) return expectedResult;

  const indicator = parseOptionalText(
    payload.performance_indicator,
    "Performance indicator",
    PLAN_TEXT_MAX,
  );
  if ("error" in indicator) return indicator;

  const period = parseOptionalText(
    payload.implementation_period,
    "Period of implementation",
    PLAN_SHORT_TEXT_MAX,
  );
  if ("error" in period) return period;

  const budgetYear = parsePlanYear(payload.budget_year, "Budget Year");
  if ("error" in budgetYear) return budgetYear;

  const ps = parseMoney(payload.ps_budget, "PS budget");
  if ("error" in ps) return ps;
  const mooe = parseMoney(payload.mooe_budget, "MOOE budget");
  if ("error" in mooe) return mooe;
  const co = parseMoney(payload.co_budget, "CO budget");
  if ("error" in co) return co;

  const office = parseOptionalText(
    payload.responsible_office,
    "Responsible office",
    PLAN_OFFICE_MAX,
  );
  if ("error" in office) return office;

  const objectiveId = parseOptionalUuid(
    payload.cbydp_objective_id,
    "Related CBYDP objective",
  );
  if ("error" in objectiveId) return objectiveId;

  return {
    value: {
      reference_code: referenceCode.value,
      title: title.value,
      description: description.value,
      expected_result: expectedResult.value,
      performance_indicator: indicator.value,
      implementation_period: period.value,
      budget_year: budgetYear.value,
      ps_budget: ps.value,
      mooe_budget: mooe.value,
      co_budget: co.value,
      responsible_office: office.value,
      cbydp_objective_id: objectiveId.value,
    },
  };
}

export function validateProjectCreatePayload(
  payload: Record<string, unknown>,
): PlanValidationResult<ValidatedProjectPlanPayload> {
  const name = parseRequiredText(payload.name, "Project name", PROJECT_NAME_MAX);
  if ("error" in name) return name;

  const category = parseRequiredText(
    payload.category,
    "Project category",
    PROJECT_CATEGORY_MAX,
  );
  if ("error" in category) return category;

  const budget = parseMoney(payload.budget, "Budget");
  if ("error" in budget) return budget;

  const fiscalYear = parsePlanYear(payload.fiscal_year, "Budget Year");
  if ("error" in fiscalYear) return fiscalYear;

  const planId = parseOptionalUuid(
    payload.abyip_ppa_id,
    "ABYIP PPA reference",
  );
  if ("error" in planId) return planId;

  return {
    value: {
      name: name.value,
      category: category.value,
      budget: budget.value,
      fiscal_year: fiscalYear.value,
      abyip_ppa_id: planId.value,
    },
  };
}

export function validateProjectLinkUpdatePayload(
  payload: Record<string, unknown>,
): PlanValidationResult<ValidatedProjectLinkUpdate> {
  const fiscalYear = parsePlanYear(payload.fiscal_year, "Budget Year");
  if ("error" in fiscalYear) return fiscalYear;

  const planId = parseOptionalUuid(
    payload.abyip_ppa_id,
    "ABYIP PPA reference",
  );
  if ("error" in planId) return planId;

  return {
    value: {
      fiscal_year: fiscalYear.value,
      abyip_ppa_id: planId.value,
    },
  };
}

/**
 * Validates the project Budget Year against a linked ABYIP PPA and, when the
 * PPA has a related CBYDP objective, against that objective's multi-year
 * target period. The PPA year is the project Budget Year; the CBYDP period is
 * only a range check.
 */
export function validateBudgetYearAgainstPlan(options: {
  fiscalYear: number;
  ppaBudgetYear: number;
  cbydpStartYear?: number | null;
  cbydpEndYear?: number | null;
}): string | null {
  if (options.fiscalYear !== options.ppaBudgetYear) {
    return "Budget Year must match the selected ABYIP PPA year.";
  }

  const start = options.cbydpStartYear;
  const end = options.cbydpEndYear;
  if (
    start != null &&
    end != null &&
    (options.fiscalYear < start || options.fiscalYear > end)
  ) {
    return "Budget Year must fall within the linked CBYDP objective period.";
  }

  return null;
}

export function isProjectPlanEditable(status: string | null | undefined) {
  return !["Awarded", "Completed"].includes((status ?? "").trim());
}

/**
 * Maps database trigger error markers to clear API responses. Returns null
 * when the error is not a known plan-linking error.
 */
export function planWriteError(error: {
  code?: string;
  message?: string;
}): { error: string; status: number } | null {
  const message = error.message ?? "";

  if (message.includes("CBYDP_OBJECTIVE_NOT_FOUND")) {
    return { error: "The selected CBYDP objective was not found.", status: 400 };
  }
  if (message.includes("CBYDP_OBJECTIVE_BARANGAY_MISMATCH")) {
    return {
      error: "You may only use plan records from your own barangay.",
      status: 403,
    };
  }
  if (message.includes("ABYIP_OUTSIDE_CBYDP_PERIOD")) {
    return {
      error:
        "The ABYIP Budget Year must fall within the linked CBYDP objective period.",
      status: 400,
    };
  }
  if (message.includes("CBYDP_OBJECTIVE_HAS_CONFLICTING_PPAS")) {
    return {
      error:
        "This CBYDP objective is linked to ABYIP PPAs that conflict with the new barangay or target period.",
      status: 409,
    };
  }
  if (message.includes("ABYIP_PPA_NOT_FOUND")) {
    return { error: "The selected ABYIP PPA was not found.", status: 400 };
  }
  if (message.includes("ABYIP_PPA_BARANGAY_MISMATCH")) {
    return {
      error: "You may only link an ABYIP PPA from your own barangay.",
      status: 403,
    };
  }
  if (message.includes("BUDGET_YEAR_MISMATCH")) {
    return {
      error: "Budget Year must match the selected ABYIP PPA year.",
      status: 400,
    };
  }
  if (message.includes("BUDGET_YEAR_OUTSIDE_CBYDP_PERIOD")) {
    return {
      error: "Budget Year must fall within the linked CBYDP objective period.",
      status: 400,
    };
  }

  return null;
}

export function planDisplayLabel(ppa: AbyipPpa): string {
  return `${ppa.reference_code} — ${ppa.title} (${ppa.budget_year})`;
}
