import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;

const OBJECTIVE_ID = "11111111-1111-4111-8111-111111111111";
const PPA_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_PPA_ID = "44444444-4444-4444-8444-444444444444";

const state = vi.hoisted(() => ({
  currentUser: { id: "chair-1" } as { id: string } | null,
  profile: null as Row | null,
  profileError: null as { code?: string } | null,
  projects: [] as Row[],
  objectives: [] as Row[],
  ppas: [] as Row[],
  writeError: null as { code?: string; message?: string } | null,
  inserts: [] as { table: string; payload: Row }[],
  updates: [] as { table: string; payload: Row; id: string }[],
}));

vi.mock("@supabase/supabase-js", () => {
  const makeBuilder = (table: string) => {
    let operation: "select" | "insert" | "update" = "select";
    let payload: Row = {};
    let singleMode: "single" | "maybe" | null = null;
    const filters: Row = {};

    const rowsFor = () => {
      if (table === "projects") return state.projects;
      if (table === "cbydp_objectives") return state.objectives;
      if (table === "abyip_ppas") return state.ppas;
      return [];
    };

    const resolve = () => {
      if (table === "profiles") {
        return {
          data: singleMode ? state.profile : state.profile ? [state.profile] : [],
          error: state.profileError,
        };
      }

      const rows = rowsFor();

      if (operation === "insert") {
        state.inserts.push({ table, payload });
        if (state.writeError) return { data: null, error: state.writeError };
        const row = { id: 10, ...payload };
        rows.push(row);
        return { data: row, error: null };
      }

      if (operation === "update") {
        const id = String(filters.id);
        state.updates.push({ table, payload, id });
        if (state.writeError) return { data: null, error: state.writeError };
        const index = rows.findIndex((row) => String(row.id) === id);
        if (index < 0) return { data: null, error: null };
        const updated = { ...rows[index], ...payload };
        rows[index] = updated;
        return { data: updated, error: null };
      }

      const matched = rows.filter((row) =>
        Object.entries(filters).every(
          ([key, value]) => String(row[key]) === String(value),
        ),
      );
      if (singleMode) return { data: matched[0] ?? null, error: null };
      return { data: matched, error: null };
    };

    const builder: Record<string, unknown> = {
      select: () => builder,
      insert: (value: Row) => {
        operation = "insert";
        payload = value;
        return builder;
      },
      update: (value: Row) => {
        operation = "update";
        payload = value;
        return builder;
      },
      eq: (column: string, value: unknown) => {
        filters[column] = value;
        return builder;
      },
      single: () => {
        singleMode = "single";
        return builder;
      },
      maybeSingle: () => {
        singleMode = "maybe";
        return builder;
      },
      then: (
        onFulfilled: (value: unknown) => unknown,
        onRejected?: (reason: unknown) => unknown,
      ) => Promise.resolve(resolve()).then(onFulfilled, onRejected),
    };

    return builder;
  };

  return { createClient: () => ({ from: (table: string) => makeBuilder(table) }) };
});

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: {
      getUser: async () => ({ data: { user: state.currentUser }, error: null }),
    },
  }),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [], set: () => {} }),
}));

import { POST } from "@/app/api/projects/route";
import { PATCH } from "@/app/api/projects/[id]/route";

const validProject = {
  name: "Youth Learning Camp",
  category: "Education",
  budget: "15000",
  fiscal_year: "2025",
  abyip_ppa_id: PPA_ID,
};

async function callPost(body: unknown) {
  const response = await POST(
    new NextRequest("http://localhost/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
  return { status: response.status, body: await response.json() };
}

async function callPatch(body: unknown, id = "7") {
  const response = await PATCH(
    new NextRequest(`http://localhost/api/projects/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
  return { status: response.status, body: await response.json() };
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");

  state.currentUser = { id: "chair-1" };
  state.profile = {
    id: "chair-1",
    role_type: "SK_Chairperson",
    approval_status: "approved",
    barangay: "Adia",
    full_name: "Maria Santos",
    username: "maria",
  };
  state.profileError = null;
  state.projects = [
    {
      id: 7,
      name: "Legacy Project",
      status: "Proposed",
      barangay: "Adia, Agoncillo",
      location: "Adia, Agoncillo",
      fiscal_year: 2025,
      abyip_ppa_id: null,
    },
    {
      id: 8,
      name: "Other Barangay Project",
      status: "Proposed",
      barangay: "Bagong Sikat, Agoncillo",
      location: "Bagong Sikat, Agoncillo",
      fiscal_year: 2025,
      abyip_ppa_id: null,
    },
  ];
  state.objectives = [
    {
      id: OBJECTIVE_ID,
      barangay: "Adia, Agoncillo",
      target_start_year: 2024,
      target_end_year: 2026,
    },
  ];
  state.ppas = [
    {
      id: PPA_ID,
      barangay: "Adia, Agoncillo",
      reference_code: "R-001",
      title: "Youth Learning Camp",
      budget_year: 2025,
      cbydp_objective_id: OBJECTIVE_ID,
    },
    {
      id: "55555555-5555-4555-8555-555555555555",
      barangay: "Adia, Agoncillo",
      reference_code: "R-002",
      title: "Bad Year PPA",
      budget_year: 2027,
      cbydp_objective_id: OBJECTIVE_ID,
    },
    {
      id: OTHER_PPA_ID,
      barangay: "Bagong Sikat, Agoncillo",
      reference_code: "R-003",
      title: "Other Barangay PPA",
      budget_year: 2025,
      cbydp_objective_id: null,
    },
  ];
  state.writeError = null;
  state.inserts = [];
  state.updates = [];
});

describe("POST /api/projects authorization", () => {
  it("requires a session", async () => {
    state.currentUser = null;
    const { status } = await callPost(validProject);
    expect(status).toBe(401);
  });

  it.each([
    ["SK_Treasurer", "approved"],
    ["SK_Chairperson", "pending"],
    ["Admin", "approved"],
    ["Vendor", "approved"],
  ])("rejects role %s with status %s", async (role, approval) => {
    state.profile = {
      ...state.profile,
      role_type: role,
      approval_status: approval,
    };
    const { status } = await callPost(validProject);
    expect(status).toBe(403);
    expect(state.inserts).toHaveLength(0);
  });
});

describe("POST /api/projects plan validation", () => {
  it("preserves unlinked legacy-style project creation for historical years", async () => {
    const { status, body } = await callPost({
      name: "Old Project",
      category: "Education",
      budget: "2500",
      fiscal_year: "2019",
      abyip_ppa_id: null,
    });

    expect(status).toBe(201);
    expect(body.data).toMatchObject({
      fiscal_year: 2019,
      abyip_ppa_id: null,
      barangay: "Adia, Agoncillo",
      status: "Proposed",
    });
    expect(state.inserts[0].payload).toMatchObject({
      barangay: "Adia, Agoncillo",
      location: "Adia, Agoncillo",
      status: "Proposed",
      is_open_for_bidding: false,
      proposedBy: "Maria Santos",
    });
  });

  it("creates a project linked to a same-barangay ABYIP PPA with matching Budget Year", async () => {
    const { status, body } = await callPost(validProject);

    expect(status).toBe(201);
    expect(body.data).toMatchObject({
      fiscal_year: 2025,
      abyip_ppa_id: PPA_ID,
      barangay: "Adia, Agoncillo",
    });
  });

  it("rejects a missing ABYIP PPA", async () => {
    const { status, body } = await callPost({
      ...validProject,
      abyip_ppa_id: "99999999-9999-4999-8999-999999999999",
    });

    expect(status).toBe(400);
    expect(body.error).toContain("not found");
    expect(state.inserts).toHaveLength(0);
  });

  it("rejects another barangay's ABYIP PPA", async () => {
    const { status, body } = await callPost({
      ...validProject,
      abyip_ppa_id: OTHER_PPA_ID,
    });

    expect(status).toBe(403);
    expect(body.error).toContain("own barangay");
    expect(state.inserts).toHaveLength(0);
  });

  it("rejects a client Budget Year that conflicts with the ABYIP PPA", async () => {
    const { status, body } = await callPost({
      ...validProject,
      fiscal_year: "2026",
    });

    expect(status).toBe(400);
    expect(body.error).toContain("must match");
    expect(state.inserts).toHaveLength(0);
  });

  it("rejects a Budget Year outside the linked CBYDP objective period", async () => {
    const { status, body } = await callPost({
      ...validProject,
      abyip_ppa_id: "55555555-5555-4555-8555-555555555555",
      fiscal_year: "2027",
    });

    expect(status).toBe(400);
    expect(body.error).toContain("CBYDP objective period");
    expect(state.inserts).toHaveLength(0);
  });

  it("returns a clear error when the database trigger rejects the link", async () => {
    state.writeError = {
      code: "P0001",
      message: "BUDGET_YEAR_MISMATCH",
    };
    const { status, body } = await callPost(validProject);
    expect(status).toBe(400);
    expect(body.error).toContain("Budget Year");
  });
});

describe("PATCH /api/projects/[id] plan link", () => {
  it("links an existing project to a same-barangay PPA", async () => {
    const { status, body } = await callPatch({
      fiscal_year: "2025",
      abyip_ppa_id: PPA_ID,
    });

    expect(status).toBe(200);
    expect(body.data.abyip_ppa_id).toBe(PPA_ID);
    expect(state.updates[0]).toMatchObject({
      table: "projects",
      id: "7",
      payload: { fiscal_year: 2025, abyip_ppa_id: PPA_ID },
    });
  });

  it("clears a legacy project's plan link without changing its year", async () => {
    state.projects[0] = { ...state.projects[0], fiscal_year: 2019 };
    const { status, body } = await callPatch({
      fiscal_year: "2019",
      abyip_ppa_id: null,
    });

    expect(status).toBe(200);
    expect(body.data).toMatchObject({
      fiscal_year: 2019,
      abyip_ppa_id: null,
    });
  });

  it("blocks editing a project from another barangay", async () => {
    const { status, body } = await callPatch(
      { fiscal_year: "2025", abyip_ppa_id: null },
      "8",
    );

    expect(status).toBe(403);
    expect(body.error).toContain("different barangay");
    expect(state.updates).toHaveLength(0);
  });

  it("rejects a conflicting Budget Year", async () => {
    const { status, body } = await callPatch({
      fiscal_year: "2024",
      abyip_ppa_id: PPA_ID,
    });

    expect(status).toBe(400);
    expect(body.error).toContain("must match");
    expect(state.updates).toHaveLength(0);
  });

  it("rejects a cross-barangay PPA", async () => {
    const { status } = await callPatch({
      fiscal_year: "2025",
      abyip_ppa_id: OTHER_PPA_ID,
    });

    expect(status).toBe(403);
    expect(state.updates).toHaveLength(0);
  });

  it("rejects plan changes on an awarded project", async () => {
    state.projects[0] = { ...state.projects[0], status: "Awarded" };
    const { status, body } = await callPatch({
      fiscal_year: "2025",
      abyip_ppa_id: PPA_ID,
    });

    expect(status).toBe(409);
    expect(body.error).toContain("Awarded or completed");
  });

  it("rejects an invalid project id", async () => {
    const { status } = await callPatch(
      { fiscal_year: "2025", abyip_ppa_id: null },
      "abc",
    );
    expect(status).toBe(400);
  });
});
