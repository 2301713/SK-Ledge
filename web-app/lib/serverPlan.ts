import type { SupabaseClient } from "@supabase/supabase-js";
import { canonicalizeBarangay } from "@/lib/batangasBarangays";
import { validateBudgetYearAgainstPlan } from "@/lib/projectPlan";

export interface PlanLinkError {
  error: string;
  status: number;
}

function sameBarangay(left: string | null | undefined, right: string) {
  const canonicalLeft = canonicalizeBarangay(left ?? "") ?? (left ?? "").trim();
  const canonicalRight =
    canonicalizeBarangay(right) ?? right.trim();
  return canonicalLeft.length > 0 && canonicalLeft === canonicalRight;
}

export async function validateAbyipObjectiveLink(
  admin: SupabaseClient,
  barangay: string,
  objectiveId: string | null,
  budgetYear: number,
): Promise<PlanLinkError | null> {
  if (!objectiveId) return null;

  const { data: objective, error } = await admin
    .from("cbydp_objectives")
    .select("id, barangay, target_start_year, target_end_year")
    .eq("id", objectiveId)
    .maybeSingle();

  if (error) {
    console.error("Failed to verify CBYDP objective link.", {
      code: error.code,
    });
    return { error: "Failed to verify the CBYDP objective.", status: 500 };
  }

  if (!objective) {
    return {
      error: "The selected CBYDP objective was not found.",
      status: 400,
    };
  }

  if (!sameBarangay(objective.barangay, barangay)) {
    return {
      error: "You may only use plan records from your own barangay.",
      status: 403,
    };
  }

  if (
    budgetYear < Number(objective.target_start_year) ||
    budgetYear > Number(objective.target_end_year)
  ) {
    return {
      error:
        "The ABYIP Budget Year must fall within the linked CBYDP objective period.",
      status: 400,
    };
  }

  return null;
}

export async function validateProjectAbyipLink(
  admin: SupabaseClient,
  barangay: string,
  ppaId: string | null,
  fiscalYear: number,
): Promise<PlanLinkError | null> {
  if (!ppaId) return null;

  const { data: ppa, error } = await admin
    .from("abyip_ppas")
    .select("id, barangay, budget_year, cbydp_objective_id")
    .eq("id", ppaId)
    .maybeSingle();

  if (error) {
    console.error("Failed to verify ABYIP PPA link.", { code: error.code });
    return { error: "Failed to verify the ABYIP PPA.", status: 500 };
  }

  if (!ppa) {
    return { error: "The selected ABYIP PPA was not found.", status: 400 };
  }

  if (!sameBarangay(ppa.barangay, barangay)) {
    return {
      error: "You may only link an ABYIP PPA from your own barangay.",
      status: 403,
    };
  }

  let cbydpStartYear: number | null = null;
  let cbydpEndYear: number | null = null;

  if (ppa.cbydp_objective_id) {
    const { data: objective, error: objectiveError } = await admin
      .from("cbydp_objectives")
      .select("id, barangay, target_start_year, target_end_year")
      .eq("id", ppa.cbydp_objective_id)
      .maybeSingle();

    if (objectiveError) {
      console.error("Failed to verify linked CBYDP objective.", {
        code: objectiveError.code,
      });
      return {
        error: "Failed to verify the linked CBYDP objective.",
        status: 500,
      };
    }

    if (!objective) {
      return {
        error: "The CBYDP objective linked to this ABYIP PPA was not found.",
        status: 400,
      };
    }

    if (!sameBarangay(objective.barangay, barangay)) {
      return {
        error: "You may only use plan records from your own barangay.",
        status: 403,
      };
    }

    cbydpStartYear = Number(objective.target_start_year);
    cbydpEndYear = Number(objective.target_end_year);
  }

  const budgetError = validateBudgetYearAgainstPlan({
    fiscalYear,
    ppaBudgetYear: Number(ppa.budget_year),
    cbydpStartYear,
    cbydpEndYear,
  });

  if (budgetError) {
    return { error: budgetError, status: 400 };
  }

  return null;
}
