import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { canonicalizeBarangay } from "@/lib/batangasBarangays";
import {
  canPublishForBidding,
  canRecordProjectDecision,
  PROJECT_APPROVER_ROLE,
} from "@/lib/projectApproval";
import {
  MEETING_MINUTES_KIND,
  RESOLUTION_KIND,
  validateProjectDecisionPayload,
} from "@/lib/projectDecision";
import { RECEIPT_BUCKET } from "@/lib/receipts";

export const runtime = "nodejs";

const errorResponse = (error: string, status: number) =>
  NextResponse.json({ error }, { status });

const parseDate = (value: unknown): string | null => {
  if (typeof value !== "string" || value.trim().length === 0) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
};

const readText = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

type DecisionDocument = {
  id: string;
  storage_path: string;
};

type DocumentCheck =
  | { error: string; status: number }
  | { document: DecisionDocument };

async function verifyDecisionDocument(
  admin: SupabaseClient,
  options: {
    id: string;
    expectedKind: string;
    label: string;
    projectId: number;
    userId: string;
  },
): Promise<DocumentCheck> {
  const { data: document, error } = await admin
    .from("documents")
    .select("id, uploaded_by, document_kind, project_id, storage_path")
    .eq("id", options.id)
    .maybeSingle();

  if (error) {
    console.error(`Failed to verify the ${options.label}.`, {
      code: error.code,
    });
    return { error: `Failed to verify the ${options.label}.`, status: 500 };
  }

  if (!document) {
    return { error: `The ${options.label} was not found.`, status: 400 };
  }

  if (document.uploaded_by !== options.userId) {
    return {
      error: `The ${options.label} was not uploaded from your account.`,
      status: 400,
    };
  }

  if (String(document.project_id ?? "") !== String(options.projectId)) {
    return {
      error: `The ${options.label} is linked to a different project.`,
      status: 400,
    };
  }

  if (document.document_kind !== options.expectedKind) {
    return {
      error: `The ${options.label} was not uploaded as ${options.expectedKind}.`,
      status: 400,
    };
  }

  return {
    document: { id: document.id, storage_path: document.storage_path },
  };
}

async function cleanupDecisionDocuments(
  admin: SupabaseClient,
  documents: DecisionDocument[],
) {
  const paths = documents
    .map((document) => document.storage_path)
    .filter(Boolean);

  if (paths.length > 0) {
    const { error } = await admin.storage.from(RECEIPT_BUCKET).remove(paths);
    if (error) {
      console.error("Failed to remove decision files during cleanup.", {
        message: error.message,
      });
    }
  }

  for (const document of documents) {
    const { error } = await admin
      .from("documents")
      .delete()
      .eq("id", document.id);

    if (error) {
      console.error("Failed to remove decision metadata during cleanup.", {
        code: error.code,
      });
    }
  }
}

function decisionErrorResponse(error: { code?: string; message?: string }) {
  const message = error.message ?? "";

  if (error.code === "P0002" || message.includes("PROJECT_NOT_FOUND")) {
    return errorResponse("Project was not found.", 404);
  }

  if (message.includes("PROJECT_STATUS_CHANGED")) {
    return errorResponse(
      "The project changed before the decision was saved. Refresh and try again.",
      409,
    );
  }

  if (message.includes("INVALID_MINUTES_DOCUMENT")) {
    return errorResponse(
      "The meeting minutes document is not valid for this project.",
      400,
    );
  }

  if (message.includes("INVALID_RESOLUTION_DOCUMENT")) {
    return errorResponse(
      "The resolution document is not valid for this project.",
      400,
    );
  }

  if (
    message.includes("DUPLICATE_DECISION_DOCUMENTS") ||
    message.includes("INVALID_DECISION_OUTCOME")
  ) {
    return errorResponse(
      "The decision details are not valid. Check the files and try again.",
      400,
    );
  }

  if (error.code === "23505") {
    return errorResponse(
      "A decision was already recorded for this project. Refresh and try again.",
      409,
    );
  }

  return errorResponse("Failed to record the decision.", 500);
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    if (!/^\d+$/.test(id)) {
      return errorResponse("Invalid project reference.", 400);
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
      console.error(
        "Project decision lookup is missing required Supabase configuration.",
      );
      return errorResponse("Server configuration error.", 500);
    }

    const cookieStore = await cookies();
    const supabaseAuth = createServerClient(supabaseUrl, supabaseAnonKey, {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (cookiesToSet) => {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        },
      },
    });

    const {
      data: { user },
      error: authError,
    } = await supabaseAuth.auth.getUser();

    if (authError || !user) {
      return errorResponse(
        "Unauthenticated. Valid session cookie required.",
        401,
      );
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
    });

    const { data: profile, error: profileError } = await supabaseAdmin
      .from("profiles")
      .select("id, role_type, approval_status, barangay")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError) {
      console.error("Failed to load decision viewer profile.", {
        code: profileError.code,
      });
      return errorResponse("Failed to verify your permissions.", 500);
    }

    if (!canRecordProjectDecision(profile?.role_type, profile?.approval_status)) {
      return errorResponse(
        "Forbidden. Only an approved SK Chairperson may view project decision records.",
        403,
      );
    }

    const { data: project, error: projectError } = await supabaseAdmin
      .from("projects")
      .select("id, barangay, location")
      .eq("id", id)
      .maybeSingle();

    if (projectError) {
      console.error("Failed to load project for decision lookup.", {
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
    const officialBarangay = canonicalizeBarangay(profile?.barangay ?? "");

    if (!projectBarangay || projectBarangay !== officialBarangay) {
      return errorResponse(
        "Forbidden. The project belongs to a different barangay.",
        403,
      );
    }

    const { data: decision, error: decisionError } = await supabaseAdmin
      .from("project_decisions")
      .select("*")
      .eq("project_id", project.id)
      .maybeSingle();

    if (decisionError) {
      console.error("Failed to load project decision.", {
        code: decisionError.code,
      });
      return errorResponse("Failed to load the decision record.", 500);
    }

    if (!decision) {
      return NextResponse.json({ data: null });
    }

    const documentIds = [
      decision.minutes_document_id,
      decision.resolution_document_id,
    ].filter(Boolean);

    const { data: documents, error: documentsError } = await supabaseAdmin
      .from("documents")
      .select("id, file_name, mime_type, size_bytes, sha256")
      .in("id", documentIds);

    if (documentsError) {
      console.error("Failed to load decision documents.", {
        code: documentsError.code,
      });
      return errorResponse("Failed to load the decision documents.", 500);
    }

    const documentById = new Map(
      (documents ?? []).map((document) => [document.id, document]),
    );

    const profileIds = [decision.chairperson_id, decision.recorded_by].filter(
      Boolean,
    );

    const { data: people, error: peopleError } = await supabaseAdmin
      .from("profiles")
      .select("id, full_name")
      .in("id", profileIds);

    if (peopleError) {
      console.error("Failed to load decision people.", {
        code: peopleError.code,
      });
      return errorResponse("Failed to load the decision record.", 500);
    }

    const personById = new Map(
      (people ?? []).map((person) => [person.id, person]),
    );

    return NextResponse.json({
      data: {
        ...decision,
        minutes_document:
          documentById.get(decision.minutes_document_id) ?? null,
        resolution_document:
          documentById.get(decision.resolution_document_id) ?? null,
        chairperson: personById.get(decision.chairperson_id) ?? null,
        recorder: personById.get(decision.recorded_by) ?? null,
      },
    });
  } catch (error) {
    console.error("Unexpected project decision lookup failure.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return errorResponse("Internal server error.", 500);
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    if (!/^\d+$/.test(id)) {
      return errorResponse("Invalid project reference.", 400);
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
      console.error(
        "Project approval is missing required Supabase configuration.",
      );
      return errorResponse("Server configuration error.", 500);
    }

    const cookieStore = await cookies();
    const supabaseAuth = createServerClient(supabaseUrl, supabaseAnonKey, {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (cookiesToSet) => {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        },
      },
    });

    const {
      data: { user },
      error: authError,
    } = await supabaseAuth.auth.getUser();

    if (authError || !user) {
      return errorResponse(
        "Unauthenticated. Valid session cookie required.",
        401,
      );
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
    });

    const { data: profile, error: profileError } = await supabaseAdmin
      .from("profiles")
      .select("id, role_type, approval_status, barangay")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError) {
      console.error("Failed to load project approval profile.", {
        code: profileError.code,
      });
      return errorResponse("Failed to verify your permissions.", 500);
    }

    if (!canRecordProjectDecision(profile?.role_type, profile?.approval_status)) {
      return errorResponse(
        "Forbidden. Only an approved SK Chairperson may record project approval or rejection.",
        403,
      );
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return errorResponse("Request body must contain valid JSON.", 400);
    }

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return errorResponse("Request body must be a JSON object.", 400);
    }

    const payload = body as Record<string, unknown>;
    const action = readText(payload.action);

    const { data: project, error: projectError } = await supabaseAdmin
      .from("projects")
      .select(
        "id, name, status, barangay, location, is_open_for_bidding, bid_deadline",
      )
      .eq("id", id)
      .maybeSingle();

    if (projectError) {
      console.error("Failed to load project for approval.", {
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
    const officialBarangay = canonicalizeBarangay(profile?.barangay ?? "");

    if (!projectBarangay || projectBarangay !== officialBarangay) {
      return errorResponse(
        "Forbidden. The project belongs to a different barangay.",
        403,
      );
    }

    if (action === "approve" || action === "reject") {
      if (project.status !== "Proposed") {
        return errorResponse(
          `This project is already ${project.status}. A recorded approval decision cannot be changed.`,
          409,
        );
      }

      const validation = validateProjectDecisionPayload(action, payload);
      if ("error" in validation) {
        return errorResponse(validation.error, 400);
      }

      const decision = validation.value;

      const minutesCheck = await verifyDecisionDocument(supabaseAdmin, {
        id: decision.minutesDocumentId,
        expectedKind: MEETING_MINUTES_KIND,
        label: "meeting minutes document",
        projectId: Number(project.id),
        userId: user.id,
      });

      if ("error" in minutesCheck) {
        return errorResponse(minutesCheck.error, minutesCheck.status);
      }

      const resolutionCheck = await verifyDecisionDocument(supabaseAdmin, {
        id: decision.resolutionDocumentId,
        expectedKind: RESOLUTION_KIND,
        label: "resolution document",
        projectId: Number(project.id),
        userId: user.id,
      });

      if ("error" in resolutionCheck) {
        return errorResponse(resolutionCheck.error, resolutionCheck.status);
      }

      const { data: savedDecision, error: saveError } = await supabaseAdmin.rpc(
        "record_project_decision",
        {
          p_project_id: Number(project.id),
          p_outcome: decision.outcome,
          p_meeting_date: decision.meetingDate.slice(0, 10),
          p_resolution_number: decision.resolutionNumber,
          p_resolution_date: decision.resolutionDate.slice(0, 10),
          p_preparer_name: decision.preparerName,
          p_preparer_role: decision.preparerRole,
          p_minutes_document_id: decision.minutesDocumentId,
          p_resolution_document_id: decision.resolutionDocumentId,
          p_chairperson_id: user.id,
          p_chairperson_approved_at: decision.chairpersonApprovedAt,
          p_decision_remarks: decision.remarks,
          p_recorded_by: user.id,
        },
      );

      if (saveError) {
        console.error("Failed to record project decision.", {
          code: saveError.code,
        });

        await cleanupDecisionDocuments(supabaseAdmin, [
          minutesCheck.document,
          resolutionCheck.document,
        ]);

        return decisionErrorResponse(saveError);
      }

      return NextResponse.json({ data: savedDecision });
    }

    if (action === "publish_bidding" || action === "close_bidding") {
      if (profile?.role_type !== PROJECT_APPROVER_ROLE) {
        return errorResponse(
          "Forbidden. Only the SK Chairperson may open or close project bidding.",
          403,
        );
      }

      if (action === "close_bidding") {
        const { data: updated, error: closeError } = await supabaseAdmin
          .from("projects")
          .update({ is_open_for_bidding: false })
          .eq("id", project.id)
          .select("id, status, is_open_for_bidding, bid_deadline")
          .maybeSingle();

        if (closeError || !updated) {
          return errorResponse("Failed to close bidding.", 500);
        }

        return NextResponse.json({ data: updated });
      }

      if (!canPublishForBidding(project)) {
        return errorResponse(
          "This project has not been officially approved for bidding.",
          409,
        );
      }

      const deadline = parseDate(payload.bid_deadline);
      if (!deadline) {
        return errorResponse("A valid bidding deadline is required.", 400);
      }

      if (Date.parse(deadline) <= Date.now()) {
        return errorResponse("The bidding deadline must be in the future.", 400);
      }

      const { data: updated, error: publishError } = await supabaseAdmin
        .from("projects")
        .update({
          is_open_for_bidding: true,
          bid_deadline: deadline,
        })
        .eq("id", project.id)
        .eq("status", "Approved")
        .select("id, status, is_open_for_bidding, bid_deadline")
        .maybeSingle();

      if (publishError) {
        console.error("Failed to open project bidding.", {
          code: publishError.code,
        });
        return errorResponse(
          `Failed to open bidding: ${publishError.message}`,
          500,
        );
      }

      if (!updated) {
        return errorResponse(
          "Only an approved project can be opened for bidding.",
          409,
        );
      }

      return NextResponse.json({ data: updated });
    }

    return errorResponse(
      "Invalid action. Use approve, reject, publish_bidding, or close_bidding.",
      400,
    );
  } catch (error) {
    console.error("Unexpected project approval failure.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return errorResponse("Internal server error.", 500);
  }
}
