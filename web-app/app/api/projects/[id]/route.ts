import { NextRequest, NextResponse } from "next/server";
import { canonicalizeBarangay } from "@/lib/batangasBarangays";
import {
  isProjectPlanEditable,
  planWriteError,
  validateProjectLinkUpdatePayload,
} from "@/lib/projectPlan";
import { requireApprovedChairperson } from "@/lib/serverAuth";
import { validateProjectAbyipLink } from "@/lib/serverPlan";

export const runtime = "nodejs";

const errorResponse = (error: string, status: number) =>
  NextResponse.json({ error }, { status });

const parseJsonObject = async (
  req: NextRequest,
): Promise<Record<string, unknown> | null> => {
  try {
    const body = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) return null;
    return body as Record<string, unknown>;
  } catch {
    return null;
  }
};

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    if (!/^\d+$/.test(id)) {
      return errorResponse("Invalid project reference.", 400);
    }

    const auth = await requireApprovedChairperson();
    if ("error" in auth) return auth.error;

    const payload = await parseJsonObject(req);
    if (!payload) {
      return errorResponse("Request body must contain a valid JSON object.", 400);
    }

    const validation = validateProjectLinkUpdatePayload(payload);
    if ("error" in validation) {
      return errorResponse(validation.error, 400);
    }

    const { admin, barangay } = auth;

    const { data: project, error: projectError } = await admin
      .from("projects")
      .select("id, name, status, barangay, location")
      .eq("id", id)
      .maybeSingle();

    if (projectError) {
      console.error("Failed to load project for plan link update.", {
        code: projectError.code,
      });
      return errorResponse("Failed to load the project.", 500);
    }

    if (!project) {
      return errorResponse("Project was not found.", 404);
    }

    const projectBarangay =
      canonicalizeBarangay(project.location ?? "") ||
      canonicalizeBarangay(project.barangay ?? "");
    if (!projectBarangay || projectBarangay !== barangay) {
      return errorResponse(
        "Forbidden. The project belongs to a different barangay.",
        403,
      );
    }

    if (!isProjectPlanEditable(project.status)) {
      return errorResponse(
        "Awarded or completed projects cannot change their plan link.",
        409,
      );
    }

    const linkError = await validateProjectAbyipLink(
      admin,
      barangay,
      validation.value.abyip_ppa_id,
      validation.value.fiscal_year,
    );
    if (linkError) {
      return errorResponse(linkError.error, linkError.status);
    }

    const { data, error } = await admin
      .from("projects")
      .update(validation.value)
      .eq("id", project.id)
      .select(
        "id, name, status, barangay, location, fiscal_year, abyip_ppa_id",
      )
      .single();

    if (error) {
      const planError = planWriteError(error);
      if (planError) {
        return errorResponse(planError.error, planError.status);
      }
      if (error.code === "23514") {
        return errorResponse(
          "One or more project fields are not valid. Check the Budget Year and try again.",
          400,
        );
      }
      console.error("Failed to update project plan link.", {
        code: error.code,
      });
      return errorResponse("Failed to update the project plan link.", 500);
    }

    return NextResponse.json({ data });
  } catch (error) {
    console.error("Unexpected project plan link update failure.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return errorResponse("Internal server error.", 500);
  }
}
