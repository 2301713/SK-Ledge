import type { SupabaseClient } from "@supabase/supabase-js";
import { canonicalizeBarangay } from "@/lib/batangasBarangays";

export interface ReceivedFundLinkError {
  error: string;
  status: number;
}

const sameBarangay = (
  left: string | null | undefined,
  canonicalBarangay: string,
) => {
  const leftCanonical =
    canonicalizeBarangay(left ?? "") ?? (left ?? "").trim();
  return leftCanonical.length > 0 && leftCanonical === canonicalBarangay;
};

/**
 * Checks that optional project and ABYIP PPA links belong to the Treasurer's
 * barangay. It does not infer a link when the caller leaves either field blank.
 */
export async function validateReceivedFundLinks(
  admin: SupabaseClient,
  barangay: string,
  projectId: number | null,
  abyipPpaId: string | null,
): Promise<ReceivedFundLinkError | null> {
  let projectAbyipPpaId: string | null = null;

  if (projectId !== null) {
    const { data: project, error } = await admin
      .from("projects")
      .select("id, barangay, location, abyip_ppa_id")
      .eq("id", projectId)
      .maybeSingle();

    if (error) {
      console.error("Failed to verify received-fund project link.", {
        code: error.code,
      });
      return { error: "Failed to verify the related project.", status: 500 };
    }

    if (!project) {
      return { error: "The selected project was not found.", status: 400 };
    }

    const projectBarangay =
      canonicalizeBarangay(project.barangay ?? "") ||
      canonicalizeBarangay(project.location ?? "") ||
      (project.barangay ?? "").trim();
    if (!sameBarangay(projectBarangay, barangay)) {
      return {
        error: "You may only link a project from your own barangay.",
        status: 403,
      };
    }

    projectAbyipPpaId = project.abyip_ppa_id
      ? String(project.abyip_ppa_id)
      : null;
  }

  if (abyipPpaId !== null) {
    const { data: ppa, error } = await admin
      .from("abyip_ppas")
      .select("id, barangay")
      .eq("id", abyipPpaId)
      .maybeSingle();

    if (error) {
      console.error("Failed to verify received-fund ABYIP link.", {
        code: error.code,
      });
      return { error: "Failed to verify the related ABYIP PPA.", status: 500 };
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

    if (projectAbyipPpaId && projectAbyipPpaId !== abyipPpaId) {
      return {
        error: "The selected ABYIP PPA does not match the project's plan link.",
        status: 400,
      };
    }
  }

  return null;
}
