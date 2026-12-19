import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const MINUTES_ID = "11111111-1111-4111-8111-111111111111";
const RESOLUTION_ID = "22222222-2222-4222-8222-222222222222";

const mocks = vi.hoisted(() => ({
  currentUser: { id: "chair-1" } as { id: string } | null,
  authError: null as { message?: string } | null,
  profile: null as Record<string, unknown> | null,
  profileError: null as { code?: string } | null,
  project: null as Record<string, unknown> | null,
  projectError: null as { code?: string } | null,
  documents: {} as Record<string, Record<string, unknown> | null>,
  documentError: null as { code?: string } | null,
  decision: null as Record<string, unknown> | null,
  decisionError: null as { code?: string } | null,
  people: [] as Record<string, unknown>[],
  peopleError: null as { code?: string } | null,
  rpcResult: null as Record<string, unknown> | null,
  rpcError: null as { code?: string; message?: string } | null,
  rpcCalls: [] as { fn: string; args: Record<string, unknown> }[],
  removals: [] as string[],
  deletes: [] as string[],
  storageRemoveError: null as { message?: string } | null,
  deleteError: null as { code?: string } | null,
  updates: [] as { table: string; values: Record<string, unknown> }[],
  queriedTables: [] as string[],
  updatedProject: null as Record<string, unknown> | null,
  updateError: null as { code?: string; message?: string } | null,
}));

vi.mock("@supabase/supabase-js", () => {
  const makeBuilder = (table: string) => {
    mocks.queriedTables.push(table);
    const filters: Record<string, unknown> = {};
    let inIds: string[] | null = null;
    let deleting = false;
    let updating: Record<string, unknown> | null = null;

    const resolve = () => {
      if (deleting) {
        mocks.deletes.push(String(filters.id));
        return { data: null, error: mocks.deleteError };
      }

      if (updating) {
        return { data: mocks.updatedProject, error: mocks.updateError };
      }

      if (table === "profiles") {
        if (inIds) {
          return {
            data: mocks.people.filter((person) =>
              inIds!.includes(String(person.id)),
            ),
            error: mocks.peopleError,
          };
        }
        return { data: mocks.profile, error: mocks.profileError };
      }

      if (table === "projects") {
        return { data: mocks.project, error: mocks.projectError };
      }

      if (table === "documents") {
        if (inIds) {
          return {
            data: inIds
              .map((id) => mocks.documents[id])
              .filter((document) => document != null),
            error: mocks.documentError,
          };
        }
        return {
          data: mocks.documents[String(filters.id)] ?? null,
          error: mocks.documentError,
        };
      }

      if (table === "project_decisions") {
        return { data: mocks.decision, error: mocks.decisionError };
      }

      return { data: null, error: null };
    };

    const builder: Record<string, unknown> = {
      select: () => builder,
      eq: (column: string, value: unknown) => {
        filters[column] = value;
        return builder;
      },
      in: (_column: string, ids: string[]) => {
        inIds = ids;
        return builder;
      },
      delete: () => {
        deleting = true;
        return builder;
      },
      update: (values: Record<string, unknown>) => {
        updating = values;
        mocks.updates.push({ table, values });
        return builder;
      },
      maybeSingle: async () => resolve(),
      then: (
        onFulfilled: (value: unknown) => unknown,
        onRejected?: (reason: unknown) => unknown,
      ) => Promise.resolve(resolve()).then(onFulfilled, onRejected),
    };

    return builder;
  };

  return {
    createClient: () => ({
      from: (table: string) => makeBuilder(table),
      rpc: async (fn: string, args: Record<string, unknown>) => {
        mocks.rpcCalls.push({ fn, args });
        return { data: mocks.rpcResult, error: mocks.rpcError };
      },
      storage: {
        from: () => ({
          remove: async (paths: string[]) => {
            mocks.removals.push(...paths);
            return { data: [], error: mocks.storageRemoveError };
          },
        }),
      },
    }),
  };
});

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: {
      getUser: async () => ({
        data: { user: mocks.currentUser },
        error: mocks.authError,
      }),
    },
  }),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [], set: () => {} }),
}));

import { GET, POST } from "@/app/api/projects/[id]/approval/route";

const validBody = {
  action: "approve",
  outcome: "Approved",
  meeting_date: "2026-12-01",
  resolution_number: "SK Resolution No. 2026-014",
  resolution_date: "2026-12-02",
  preparer_name: "Ana Reyes",
  preparer_role: "SK Secretary",
  chairperson_approval_date: "2026-12-03",
  approval_remarks: "Approved by the majority during the regular session.",
  minutes_document_id: MINUTES_ID,
  resolution_document_id: RESOLUTION_ID,
};

async function callPost(body: unknown = validBody, id = "7") {
  const response = await POST(
    new NextRequest(`http://localhost/api/projects/${id}/approval`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );

  return { status: response.status, body: await response.json() };
}

async function callGet(id = "7") {
  const response = await GET(
    new NextRequest(`http://localhost/api/projects/${id}/approval`),
    { params: Promise.resolve({ id }) },
  );

  return { status: response.status, body: await response.json() };
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");

  mocks.currentUser = { id: "chair-1" };
  mocks.authError = null;
  mocks.profile = {
    id: "chair-1",
    role_type: "SK_Chairperson",
    approval_status: "approved",
    barangay: "Adia",
  };
  mocks.profileError = null;
  mocks.project = {
    id: 7,
    name: "Barangay Sports Fest",
    status: "Proposed",
    barangay: "Adia",
    location: "Adia, Agoncillo",
    is_open_for_bidding: false,
    bid_deadline: null,
  };
  mocks.projectError = null;
  mocks.documents = {
    [MINUTES_ID]: {
      id: MINUTES_ID,
      uploaded_by: "chair-1",
      document_kind: "meeting_minutes",
      project_id: 7,
      storage_path: "chair-1/minutes.pdf",
    },
    [RESOLUTION_ID]: {
      id: RESOLUTION_ID,
      uploaded_by: "chair-1",
      document_kind: "resolution",
      project_id: 7,
      storage_path: "chair-1/resolution.pdf",
    },
  };
  mocks.documentError = null;
  mocks.decision = null;
  mocks.decisionError = null;
  mocks.people = [{ id: "chair-1", full_name: "Maria Santos" }];
  mocks.peopleError = null;
  mocks.rpcResult = {
    id: "decision-1",
    project_id: 7,
    outcome: "Approved",
  };
  mocks.rpcError = null;
  mocks.rpcCalls = [];
  mocks.removals = [];
  mocks.deletes = [];
  mocks.storageRemoveError = null;
  mocks.deleteError = null;
  mocks.updates = [];
  mocks.queriedTables = [];
  mocks.updatedProject = null;
  mocks.updateError = null;
});

describe("POST /api/projects/[id]/approval authorization", () => {
  it("requires a session", async () => {
    mocks.currentUser = null;

    const { status, body } = await callPost();

    expect(status).toBe(401);
    expect(body.error).toContain("Unauthenticated");
    expect(mocks.rpcCalls).toHaveLength(0);
  });

  it.each([
    ["SK_Treasurer", "approved"],
    ["SK_Federation", "approved"],
    ["Admin", "approved"],
    ["Vendor", "approved"],
    ["SK_Chairperson", "pending"],
  ])("rejects role %s with status %s", async (role, approval) => {
    mocks.profile = {
      id: "chair-1",
      role_type: role,
      approval_status: approval,
      barangay: "Adia",
    };

    const { status, body } = await callPost();

    expect(status).toBe(403);
    expect(body.error).toContain("Only an approved SK Chairperson");
    expect(body.error).toContain("SK Council decision");
    expect(mocks.rpcCalls).toHaveLength(0);
  });

  it("rejects a Chairperson from another barangay", async () => {
    mocks.profile = {
      id: "chair-1",
      role_type: "SK_Chairperson",
      approval_status: "approved",
      barangay: "Bagong Sikat",
    };

    const { status, body } = await callPost();

    expect(status).toBe(403);
    expect(body.error).toContain("different barangay");
    expect(mocks.rpcCalls).toHaveLength(0);
  });

  it("rejects a project that is no longer Proposed", async () => {
    mocks.project = { ...mocks.project, status: "Approved" };

    const { status, body } = await callPost();

    expect(status).toBe(409);
    expect(body.error).toContain("already Approved");
    expect(mocks.rpcCalls).toHaveLength(0);
  });
});

describe("POST /api/projects/[id]/approval validation", () => {
  it.each([
    [{ meeting_date: "" }, "meeting date"],
    [{ resolution_number: " " }, "resolution number"],
    [{ resolution_date: "" }, "resolution date"],
    [{ preparer_name: "" }, "preparer name"],
    [{ preparer_role: "" }, "preparer role"],
    [{ chairperson_approval_date: "" }, "Chairperson document-approval date"],
    [{ approval_remarks: "" }, "Decision remarks"],
    [{ minutes_document_id: "bad" }, "minutes document"],
    [{ resolution_document_id: "" }, "resolution document"],
    [{ resolution_document_id: MINUTES_ID }, "different files"],
  ])("rejects %o", async (override, message) => {
    const { status, body } = await callPost({ ...validBody, ...override });

    expect(status).toBe(400);
    expect(body.error.toLowerCase()).toContain(message.toLowerCase());
    expect(mocks.rpcCalls).toHaveLength(0);
  });

  it("rejects an outcome that does not match the action", async () => {
    const { status, body } = await callPost({
      ...validBody,
      outcome: "Rejected",
    });

    expect(status).toBe(400);
    expect(body.error).toContain("does not match");
  });

  it("rejects a missing minutes document", async () => {
    mocks.documents[MINUTES_ID] = null;

    const { status, body } = await callPost();

    expect(status).toBe(400);
    expect(body.error).toContain("meeting minutes document was not found");
    expect(mocks.rpcCalls).toHaveLength(0);
  });

  it("rejects a document uploaded by another user", async () => {
    mocks.documents[MINUTES_ID] = {
      ...mocks.documents[MINUTES_ID],
      uploaded_by: "other-user",
    };

    const { status, body } = await callPost();

    expect(status).toBe(400);
    expect(body.error).toContain("not uploaded from your account");
  });

  it("rejects a document linked to a different project", async () => {
    mocks.documents[RESOLUTION_ID] = {
      ...mocks.documents[RESOLUTION_ID],
      project_id: 8,
    };

    const { status, body } = await callPost();

    expect(status).toBe(400);
    expect(body.error).toContain("linked to a different project");
  });

  it("rejects a document with the wrong kind", async () => {
    mocks.documents[MINUTES_ID] = {
      ...mocks.documents[MINUTES_ID],
      document_kind: "resolution",
    };

    const { status, body } = await callPost();

    expect(status).toBe(400);
    expect(body.error).toContain("not uploaded as meeting_minutes");
  });
});

describe("POST /api/projects/[id]/approval save", () => {
  it("saves an approved decision with the authenticated chairperson as recorder", async () => {
    const { status, body } = await callPost();

    expect(status).toBe(200);
    expect(body.data).toMatchObject({ id: "decision-1", outcome: "Approved" });
    expect(mocks.rpcCalls).toEqual([
      {
        fn: "record_project_decision",
        args: {
          p_project_id: 7,
          p_outcome: "Approved",
          p_meeting_date: "2026-12-01",
          p_resolution_number: "SK Resolution No. 2026-014",
          p_resolution_date: "2026-12-02",
          p_preparer_name: "Ana Reyes",
          p_preparer_role: "SK Secretary",
          p_minutes_document_id: MINUTES_ID,
          p_resolution_document_id: RESOLUTION_ID,
          p_chairperson_id: "chair-1",
          p_chairperson_approved_at: "2026-12-03T00:00:00.000Z",
          p_decision_remarks:
            "Approved by the majority during the regular session.",
          p_recorded_by: "chair-1",
        },
      },
    ]);
    expect(mocks.removals).toHaveLength(0);
  });

  it("saves a rejected decision with the rejection reason", async () => {
    mocks.rpcResult = {
      id: "decision-2",
      project_id: 7,
      outcome: "Rejected",
    };

    const { status, body } = await callPost({
      ...validBody,
      action: "reject",
      outcome: "Rejected",
      approval_remarks: undefined,
      rejection_reason: "The council deferred the proposal.",
    });

    expect(status).toBe(200);
    expect(body.data).toMatchObject({ outcome: "Rejected" });
    expect(mocks.rpcCalls[0].args).toMatchObject({
      p_outcome: "Rejected",
      p_decision_remarks: "The council deferred the proposal.",
    });
  });

  it("returns 409 and cleans up both files when the project changed concurrently", async () => {
    mocks.rpcError = {
      code: "P0001",
      message: "PROJECT_STATUS_CHANGED:Approved",
    };

    const { status, body } = await callPost();

    expect(status).toBe(409);
    expect(body.error).toContain("project changed");
    expect(mocks.removals).toEqual([
      "chair-1/minutes.pdf",
      "chair-1/resolution.pdf",
    ]);
    expect(mocks.deletes).toEqual([MINUTES_ID, RESOLUTION_ID]);
  });

  it("returns 500 and cleans up both files when the database save fails", async () => {
    mocks.rpcError = { code: "XX000", message: "database offline" };

    const { status, body } = await callPost();

    expect(status).toBe(500);
    expect(body.error).toBe("Failed to record the decision.");
    expect(mocks.removals).toHaveLength(2);
    expect(mocks.deletes).toEqual([MINUTES_ID, RESOLUTION_ID]);
  });
});

describe("GET /api/projects/[id]/approval", () => {
  it("returns the saved decision with documents and people", async () => {
    mocks.decision = {
      id: "decision-1",
      project_id: 7,
      outcome: "Approved",
      meeting_date: "2026-12-01",
      resolution_number: "SK Resolution No. 2026-014",
      resolution_date: "2026-12-02",
      preparer_name: "Ana Reyes",
      preparer_role: "SK Secretary",
      minutes_document_id: MINUTES_ID,
      resolution_document_id: RESOLUTION_ID,
      chairperson_id: "chair-1",
      chairperson_approved_at: "2026-12-03T00:00:00.000Z",
      decision_remarks: "Approved.",
      recorded_by: "chair-1",
      recorded_at: "2026-12-04T08:00:00.000Z",
    };
    mocks.documents[MINUTES_ID] = {
      id: MINUTES_ID,
      file_name: "minutes.pdf",
      mime_type: "application/pdf",
      size_bytes: 100,
      sha256: "a".repeat(64),
    };
    mocks.documents[RESOLUTION_ID] = {
      id: RESOLUTION_ID,
      file_name: "resolution.pdf",
      mime_type: "application/pdf",
      size_bytes: 200,
      sha256: "b".repeat(64),
    };

    const { status, body } = await callGet();

    expect(status).toBe(200);
    expect(body.data).toMatchObject({
      id: "decision-1",
      outcome: "Approved",
      resolution_number: "SK Resolution No. 2026-014",
      minutes_document: { id: MINUTES_ID, file_name: "minutes.pdf" },
      resolution_document: { id: RESOLUTION_ID, file_name: "resolution.pdf" },
      chairperson: { full_name: "Maria Santos" },
      recorder: { full_name: "Maria Santos" },
    });
  });

  it("returns null for a project without a decision record", async () => {
    const { status, body } = await callGet();

    expect(status).toBe(200);
    expect(body.data).toBeNull();
  });

  it("rejects a Treasurer", async () => {
    mocks.profile = {
      id: "chair-1",
      role_type: "SK_Treasurer",
      approval_status: "approved",
      barangay: "Adia",
    };

    const { status, body } = await callGet();

    expect(status).toBe(403);
    expect(body.error).toContain("Only an approved SK Chairperson");
  });

  it("rejects a Chairperson from another barangay", async () => {
    mocks.profile = {
      id: "chair-1",
      role_type: "SK_Chairperson",
      approval_status: "approved",
      barangay: "Bagong Sikat",
    };

    const { status } = await callGet();

    expect(status).toBe(403);
  });
});

describe("POST /api/projects/[id]/approval bidding actions", () => {
  const futureDeadline = () =>
    new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  it("opens bidding for a recorded Approved decision without a COA review query", async () => {
    mocks.project = { ...mocks.project, status: "Approved" };
    mocks.updatedProject = {
      id: 7,
      status: "Approved",
      is_open_for_bidding: true,
      bid_deadline: "2026-12-25T00:00:00.000Z",
    };

    const { status, body } = await callPost({
      action: "publish_bidding",
      bid_deadline: futureDeadline(),
    });

    expect(status).toBe(200);
    expect(body.data).toMatchObject({ is_open_for_bidding: true });
    expect(mocks.updates).toContainEqual({
      table: "projects",
      values: {
        is_open_for_bidding: true,
        bid_deadline: expect.any(String),
      },
    });
    expect(mocks.queriedTables).not.toContain("expense_audits");
  });

  it("refuses to open bidding without a recorded Approved SK Council decision", async () => {
    mocks.project = { ...mocks.project, status: "Proposed" };

    const { status, body } = await callPost({
      action: "publish_bidding",
      bid_deadline: futureDeadline(),
    });

    expect(status).toBe(409);
    expect(body.error).toBe(
      "This project does not have a recorded Approved SK Council decision for bidding.",
    );
    expect(mocks.updates).toHaveLength(0);
  });
});
