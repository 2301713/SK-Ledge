import { NextRequest, NextResponse } from "next/server";
import { planWriteError, validateProjectCreatePayload } from "@/lib/projectPlan";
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

export async function POST(req: NextRequest) {
  try {
    const auth = await requireApprovedChairperson();
    if ("error" in auth) return auth.error;

    const payload = await parseJsonObject(req);
    if (!payload) {
      return errorResponse("Request body must contain a valid JSON object.", 400);
    }

    const validation = validateProjectCreatePayload(payload);
    if ("error" in validation) {
      return errorResponse(validation.error, 400);
    }

    const { admin, barangay, profile, user } = auth;
    const project = validation.value;

    const linkError = await validateProjectAbyipLink(
      admin,
      barangay,
      project.abyip_ppa_id,
      project.fiscal_year,
    );
    if (linkError) {
      return errorResponse(linkError.error, linkError.status);
    }

    const { data, error } = await admin
      .from("projects")
      .insert({
        name: project.name,
        category: project.category,
        budget: project.budget,
        fiscal_year: project.fiscal_year,
        status: "Proposed",
        proposedBy: profile.full_name || profile.username || null,
        dateProposed: new Date().toISOString(),
        barangay,
        location: barangay,
        is_open_for_bidding: false,
        bid_deadline: null,
        abyip_ppa_id: project.abyip_ppa_id,
      })
      .select("*")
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
      console.error("Failed to create project.", {
        code: error.code,
        userId: user.id,
      });
      return errorResponse("Failed to submit the project proposal.", 500);
    }

    return NextResponse.json({ data }, { status: 201 });
  } catch (error) {
    console.error("Unexpected project creation failure.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return errorResponse("Internal server error.", 500);
  }
}
