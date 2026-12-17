import type { SupabaseClient } from "@supabase/supabase-js";
import { canonicalizeBarangay } from "@/lib/batangasBarangays";
import type { AnnualBudgetLineItemInput } from "@/lib/annualBudgets";

export interface AnnualBudgetLinkError {
  error: string;
  status: number;
}

const matchesBarangay = (
  value: string | null | undefined,
  canonicalBarangay: string,
) => {
  const canonical = canonicalizeBarangay(value ?? "") ?? (value ?? "").trim();
  return canonical.length > 0 && canonical === canonicalBarangay;
};

function projectMatchesBarangay(
  project: {
    barangay?: string | null;
    location?: string | null;
  },
  canonicalBarangay: string,
) {
  return (
    matchesBarangay(project.barangay, canonicalBarangay) ||
    matchesBarangay(project.location, canonicalBarangay)
  );
}

/**
 * Checks that every Annual Budget line item links to a same-barangay ABYIP PPA
 * and/or project for the budget year, and that paired project/PPA links agree
 * with the project's existing plan link. It never creates or infers a link.
 */
export async function validateAnnualBudgetLinks(
  admin: SupabaseClient,
  barangay: string,
  budgetYear: number,
  lineItems: readonly AnnualBudgetLineItemInput[],
): Promise<AnnualBudgetLinkError | null> {
  const ppaCache = new Map<
    string,
    | { error: AnnualBudgetLinkError }
    | { ppa: Record<string, unknown> }
  >();
  const projectCache = new Map<
    number,
    | { error: AnnualBudgetLinkError }
    | { project: Record<string, unknown> }
  >();

  for (const line of lineItems) {
    let project: Record<string, unknown> | null = null;

    if (line.project_id !== null) {
      let cached = projectCache.get(line.project_id);
      if (!cached) {
        const { data, error } = await admin
          .from("projects")
          .select("id, barangay, location, fiscal_year, abyip_ppa_id")
          .eq("id", line.project_id)
          .maybeSingle();

        if (error) {
          console.error("Failed to verify Annual Budget project link.", {
            code: error.code,
          });
          cached = {
            error: { error: "Failed to verify the related project.", status: 500 },
          };
        } else if (!data) {
          cached = {
            error: { error: "A selected project was not found.", status: 400 },
          };
        } else {
          cached = { project: data as Record<string, unknown> };
        }
        projectCache.set(line.project_id, cached);
      }

      if ("error" in cached) return cached.error;
      project = cached.project;

      if (
        !projectMatchesBarangay(
          {
            barangay: project.barangay as string | null | undefined,
            location: project.location as string | null | undefined,
          },
          barangay,
        )
      ) {
        return {
          error: "You may only link a project from your own barangay.",
          status: 403,
        };
      }

      if (Number(project.fiscal_year) !== budgetYear) {
        return {
          error: "A linked project must match the Annual Budget year.",
          status: 400,
        };
      }
    }

    if (line.abyip_ppa_id !== null) {
      let cached = ppaCache.get(line.abyip_ppa_id);
      if (!cached) {
        const { data, error } = await admin
          .from("abyip_ppas")
          .select("id, barangay, budget_year")
          .eq("id", line.abyip_ppa_id)
          .maybeSingle();

        if (error) {
          console.error("Failed to verify Annual Budget ABYIP link.", {
            code: error.code,
          });
          cached = {
            error: {
              error: "Failed to verify the related ABYIP PPA.",
              status: 500,
            },
          };
        } else if (!data) {
          cached = {
            error: {
              error: "A selected ABYIP PPA was not found.",
              status: 400,
            },
          };
        } else {
          cached = { ppa: data as Record<string, unknown> };
        }
        ppaCache.set(line.abyip_ppa_id, cached);
      }

      if ("error" in cached) return cached.error;
      const ppa = cached.ppa;

      if (!matchesBarangay(ppa.barangay as string | null, barangay)) {
        return {
          error: "You may only link an ABYIP PPA from your own barangay.",
          status: 403,
        };
      }

      if (Number(ppa.budget_year) !== budgetYear) {
        return {
          error: "A linked ABYIP PPA must match the Annual Budget year.",
          status: 400,
        };
      }

      if (
        project &&
        typeof project.abyip_ppa_id === "string" &&
        project.abyip_ppa_id.length > 0 &&
        project.abyip_ppa_id !== line.abyip_ppa_id
      ) {
        return {
          error: "The selected ABYIP PPA does not match the project's plan link.",
          status: 400,
        };
      }
    }
  }

  return null;
}
