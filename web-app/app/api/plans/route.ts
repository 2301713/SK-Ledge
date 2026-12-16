import { NextRequest, NextResponse } from "next/server";
import {
  isPlanUuid,
  planWriteError,
  validateAbyipPpaPayload,
  validateCbydpObjectivePayload,
} from "@/lib/projectPlan";
import { requireApprovedChairperson } from "@/lib/serverAuth";
import { validateAbyipObjectiveLink } from "@/lib/serverPlan";
import { canonicalizeBarangay } from "@/lib/batangasBarangays";

export const runtime = "nodejs";

const errorResponse = (error: string, status: number) =>
  NextResponse.json({ error }, { status });

const readText = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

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

const sameBarangay = (
  left: string | null | undefined,
  canonicalBarangay: string,
) =>
  (canonicalizeBarangay(left ?? "") ?? (left ?? "").trim()) ===
  canonicalBarangay;

const dbErrorResponse = (
  error: { code?: string; message?: string },
  fallback: string,
) => {
  const planError = planWriteError(error);
  if (planError) {
    return errorResponse(planError.error, planError.status);
  }
  if (error.code === "23514") {
    return errorResponse(
      "One or more plan fields are not valid. Check the values and try again.",
      400,
    );
  }
  if (error.code === "23503") {
    return errorResponse(
      "A linked plan record or profile was not found.",
      400,
    );
  }
  console.error(fallback, { code: error.code });
  return errorResponse(fallback, 500);
};

export async function GET() {
  try {
    const auth = await requireApprovedChairperson();
    if ("error" in auth) return auth.error;

    const { admin, barangay } = auth;

    const { data: objectives, error: objectivesError } = await admin
      .from("cbydp_objectives")
      .select("*")
      .eq("barangay", barangay)
      .order("created_at", { ascending: false });

    if (objectivesError) {
      return dbErrorResponse(
        objectivesError,
        "Failed to load CBYDP objectives.",
      );
    }

    const { data: ppas, error: ppasError } = await admin
      .from("abyip_ppas")
      .select("*")
      .eq("barangay", barangay)
      .order("budget_year", { ascending: false });

    if (ppasError) {
      return dbErrorResponse(ppasError, "Failed to load ABYIP PPAs.");
    }

    return NextResponse.json({
      data: {
        cbydp_objectives: objectives ?? [],
        abyip_ppas: ppas ?? [],
      },
    });
  } catch (error) {
    console.error("Unexpected plan lookup failure.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return errorResponse("Internal server error.", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireApprovedChairperson();
    if ("error" in auth) return auth.error;

    const payload = await parseJsonObject(req);
    if (!payload) {
      return errorResponse("Request body must contain a valid JSON object.", 400);
    }

    const { admin, barangay, user } = auth;
    const type = readText(payload.type);

    if (type === "cbydp") {
      const validation = validateCbydpObjectivePayload(payload);
      if ("error" in validation) {
        return errorResponse(validation.error, 400);
      }

      const { data, error } = await admin
        .from("cbydp_objectives")
        .insert({
          ...validation.value,
          barangay,
          created_by: user.id,
        })
        .select("*")
        .single();

      if (error) {
        return dbErrorResponse(error, "Failed to save the CBYDP objective.");
      }

      return NextResponse.json({ data }, { status: 201 });
    }

    if (type === "abyip") {
      const validation = validateAbyipPpaPayload(payload);
      if ("error" in validation) {
        return errorResponse(validation.error, 400);
      }

      const linkError = await validateAbyipObjectiveLink(
        admin,
        barangay,
        validation.value.cbydp_objective_id,
        validation.value.budget_year,
      );
      if (linkError) {
        return errorResponse(linkError.error, linkError.status);
      }

      const { data, error } = await admin
        .from("abyip_ppas")
        .insert({
          ...validation.value,
          barangay,
          created_by: user.id,
        })
        .select("*")
        .single();

      if (error) {
        return dbErrorResponse(error, "Failed to save the ABYIP PPA.");
      }

      return NextResponse.json({ data }, { status: 201 });
    }

    return errorResponse("Invalid plan type. Use cbydp or abyip.", 400);
  } catch (error) {
    console.error("Unexpected plan creation failure.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return errorResponse("Internal server error.", 500);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireApprovedChairperson();
    if ("error" in auth) return auth.error;

    const payload = await parseJsonObject(req);
    if (!payload) {
      return errorResponse("Request body must contain a valid JSON object.", 400);
    }

    const { admin, barangay } = auth;
    const type = readText(payload.type);
    const id = readText(payload.id);

    if (!isPlanUuid(id)) {
      return errorResponse("A valid plan record reference is required.", 400);
    }

    const table =
      type === "cbydp"
        ? "cbydp_objectives"
        : type === "abyip"
          ? "abyip_ppas"
          : null;

    if (!table) {
      return errorResponse("Invalid plan type. Use cbydp or abyip.", 400);
    }

    const { data: existing, error: lookupError } = await admin
      .from(table)
      .select("id, barangay")
      .eq("id", id)
      .maybeSingle();

    if (lookupError) {
      return dbErrorResponse(lookupError, "Failed to load the plan record.");
    }

    if (!existing) {
      return errorResponse("Plan record was not found.", 404);
    }

    if (!sameBarangay(existing.barangay, barangay)) {
      return errorResponse(
        "Forbidden. You may only change plan records from your own barangay.",
        403,
      );
    }

    if (type === "cbydp") {
      const validation = validateCbydpObjectivePayload(payload);
      if ("error" in validation) {
        return errorResponse(validation.error, 400);
      }

      const { data, error } = await admin
        .from("cbydp_objectives")
        .update(validation.value)
        .eq("id", id)
        .select("*")
        .single();

      if (error) {
        return dbErrorResponse(error, "Failed to update the CBYDP objective.");
      }

      return NextResponse.json({ data });
    }

    const validation = validateAbyipPpaPayload(payload);
    if ("error" in validation) {
      return errorResponse(validation.error, 400);
    }

    const linkError = await validateAbyipObjectiveLink(
      admin,
      barangay,
      validation.value.cbydp_objective_id,
      validation.value.budget_year,
    );
    if (linkError) {
      return errorResponse(linkError.error, linkError.status);
    }

    const { data, error } = await admin
      .from("abyip_ppas")
      .update(validation.value)
      .eq("id", id)
      .select("*")
      .single();

    if (error) {
      return dbErrorResponse(error, "Failed to update the ABYIP PPA.");
    }

    return NextResponse.json({ data });
  } catch (error) {
    console.error("Unexpected plan update failure.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return errorResponse("Internal server error.", 500);
  }
}
