import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;

const OBJECTIVE_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_OBJECTIVE_ID = "33333333-3333-4333-8333-333333333333";
const PPA_ID = "22222222-2222-4222-8222-222222222222";

const state = vi.hoisted(() => ({
  currentUser: { id: "chair-1" } as { id: string } | null,
  authError: null as { message?: string } | null,
  profile: null as Row | null,
  profileError: null as { code?: string } | null,
  objectives: [] as Row[],
  ppas: [] as Row[],
  listError: {} as Record<string, { code?: string } | null>,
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

      if (table !== "cbydp_objectives" && table !== "abyip_ppas") {
        return { data: null, error: null };
      }

      const rows = rowsFor();

      if (operation === "insert") {
        state.inserts.push({ table, payload });
        if (state.writeError) {
          return { data: null, error: state.writeError };
        }
        const row = { id: `${table}-new`, ...payload };
        rows.push(row);
        return { data: row, error: null };
      }

      if (operation === "update") {
        const id = String(filters.id);
        state.updates.push({ table, payload, id });
        if (state.writeError) {
          return { data: null, error: state.writeError };
        }
        const index = rows.findIndex((row) => String(row.id) === id);
        const existing = index >= 0 ? rows[index] : { id };
        const updated = { ...existing, ...payload };
        if (index >= 0) rows[index] = updated;
        return { data: updated, error: null };
      }

      const listError = state.listError[table] ?? null;
      if (listError) {
        return { data: null, error: listError };
      }

      const matched = rows.filter((row) =>
        Object.entries(filters).every(
          ([key, value]) => String(row[key]) === String(value),
        ),
      );

      if (singleMode) {
        return { data: matched[0] ?? null, error: null };
      }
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
      order: () => builder,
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
      getUser: async () => ({
        data: { user: state.currentUser },
        error: state.authError,
      }),
    },
  }),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [], set: () => {} }),
}));

import { GET, PATCH, POST } from "@/app/api/plans/route";

const validCbydp = {
  type: "cbydp",
  youth_development_concern: "Youth education",
  objective: "Increase youth participation",
  performance_indicator: "100 youth trained",
  target_start_year: "2024",
  target_end_year: "2026",
  ps_budget: "1000",
  mooe_budget: "2000",
  co_budget: "500",
  responsible_office: "SK Council",
};

const validAbyip = {
  type: "abyip",
  reference_code: "R-001",
  title: "Youth Learning Camp",
  description: "Three-day camp",
  expected_result: "Youth complete the camp",
  performance_indicator: "80% completion",
  implementation_period: "2025",
  budget_year: "2025",
  ps_budget: "1000",
  mooe_budget: "2000",
  co_budget: "500",
  responsible_office: "SK Council",
  cbydp_objective_id: OBJECTIVE_ID,
};

async function callPost(body: unknown) {
  const response = await POST(
    new NextRequest("http://localhost/api/plans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
  return { status: response.status, body: await response.json() };
}

async function callPatch(body: unknown) {
  const response = await PATCH(
    new NextRequest("http://localhost/api/plans", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
  return { status: response.status, body: await response.json() };
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");

  state.currentUser = { id: "chair-1" };
  state.authError = null;
  state.profile = {
    id: "chair-1",
    role_type: "SK_Chairperson",
    approval_status: "approved",
    barangay: "Adia",
    full_name: "Maria Santos",
    username: "maria",
  };
  state.profileError = null;
  state.objectives = [
    {
      id: OBJECTIVE_ID,
      barangay: "Adia, Agoncillo",
      youth_development_concern: "Youth education",
      objective: "Increase youth participation",
      performance_indicator: "100 youth trained",
      target_start_year: 2024,
      target_end_year: 2026,
      ps_budget: 1000,
      mooe_budget: 2000,
      co_budget: 500,
      total_budget: 3500,
      responsible_office: "SK Council",
      created_by: "chair-1",
    },
    {
      id: OTHER_OBJECTIVE_ID,
      barangay: "Bagong Sikat, Agoncillo",
      youth_development_concern: "Other barangay",
      objective: "Other objective",
      performance_indicator: null,
      target_start_year: 2024,
      target_end_year: 2026,
      ps_budget: 0,
      mooe_budget: 0,
      co_budget: 0,
      total_budget: 0,
      responsible_office: null,
      created_by: "other-chair",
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
      created_by: "chair-1",
    },
    {
      id: "44444444-4444-4444-8444-444444444444",
      barangay: "Bagong Sikat, Agoncillo",
      reference_code: "R-002",
      title: "Other PPA",
      budget_year: 2025,
      cbydp_objective_id: null,
      created_by: "other-chair",
    },
  ];
  state.listError = {};
  state.writeError = null;
  state.inserts = [];
  state.updates = [];
});

describe("GET /api/plans", () => {
  it("returns only plan references for the Chairperson barangay", async () => {
    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.data.cbydp_objectives).toHaveLength(1);
    expect(body.data.cbydp_objectives[0].id).toBe(OBJECTIVE_ID);
    expect(body.data.abyip_ppas).toHaveLength(1);
    expect(body.data.abyip_ppas[0].id).toBe(PPA_ID);
  });

  it("requires a session", async () => {
    state.currentUser = null;
    const response = await GET();
    expect(response.status).toBe(401);
  });

  it.each([
    ["SK_Treasurer", "approved"],
    ["SK_Chairperson", "pending"],
    ["Admin", "approved"],
  ])("rejects role %s with status %s", async (role, approval) => {
    state.profile = {
      ...state.profile,
      role_type: role,
      approval_status: approval,
    };
    const response = await GET();
    expect(response.status).toBe(403);
  });
});

describe("POST /api/plans", () => {
  it("saves a CBYDP objective with the server-derived barangay and creator", async () => {
    const { status, body } = await callPost(validCbydp);

    expect(status).toBe(201);
    expect(body.data).toMatchObject({
      barangay: "Adia, Agoncillo",
      created_by: "chair-1",
    });
    expect(state.inserts[0].table).toBe("cbydp_objectives");
  });

  it("saves an ABYIP PPA linked to a same-barangay CBYDP objective", async () => {
    const { status } = await callPost(validAbyip);

    expect(status).toBe(201);
    expect(state.inserts[0]).toMatchObject({
      table: "abyip_ppas",
      payload: {
        barangay: "Adia, Agoncillo",
        created_by: "chair-1",
        cbydp_objective_id: OBJECTIVE_ID,
      },
    });
  });

  it("allows an ABYIP PPA without a CBYDP objective", async () => {
    const { status } = await callPost({
      ...validAbyip,
      cbydp_objective_id: "",
    });

    expect(status).toBe(201);
    expect(state.inserts[0].payload.cbydp_objective_id).toBeNull();
  });

  it("rejects a CBYDP objective from another barangay", async () => {
    const { status, body } = await callPost({
      ...validAbyip,
      cbydp_objective_id: OTHER_OBJECTIVE_ID,
    });

    expect(status).toBe(403);
    expect(body.error).toContain("own barangay");
    expect(state.inserts).toHaveLength(0);
  });

  it("rejects an ABYIP Budget Year outside the linked CBYDP period", async () => {
    const { status, body } = await callPost({
      ...validAbyip,
      budget_year: "2027",
    });

    expect(status).toBe(400);
    expect(body.error).toContain("CBYDP objective period");
    expect(state.inserts).toHaveLength(0);
  });

  it("rejects a CBYDP objective with invalid years", async () => {
    const { status, body } = await callPost({
      ...validCbydp,
      target_start_year: "2030",
      target_end_year: "2025",
    });

    expect(status).toBe(400);
    expect(body.error).toContain("Target end year");
  });
});

describe("PATCH /api/plans", () => {
  it("updates a same-barangay plan record", async () => {
    const { status, body } = await callPatch({
      ...validAbyip,
      type: "abyip",
      id: PPA_ID,
      title: "Updated Youth Camp",
    });

    expect(status).toBe(200);
    expect(body.data.title).toBe("Updated Youth Camp");
    expect(state.updates).toHaveLength(1);
    expect(state.updates[0].id).toBe(PPA_ID);
  });

  it("blocks changing another barangay's plan record", async () => {
    const { status, body } = await callPatch({
      ...validCbydp,
      id: OTHER_OBJECTIVE_ID,
    });

    expect(status).toBe(403);
    expect(body.error).toContain("own barangay");
    expect(state.updates).toHaveLength(0);
  });

  it("rejects a missing plan record", async () => {
    const { status } = await callPatch({
      ...validCbydp,
      id: "99999999-9999-4999-8999-999999999999",
    });

    expect(status).toBe(404);
  });

  it("returns 409 when a CBYDP change conflicts with linked PPAs", async () => {
    state.writeError = {
      code: "P0001",
      message: "CBYDP_OBJECTIVE_HAS_CONFLICTING_PPAS",
    };

    const { status, body } = await callPatch({
      ...validCbydp,
      id: OBJECTIVE_ID,
      target_end_year: "2025",
    });

    expect(status).toBe(409);
    expect(body.error).toContain("conflict");
  });
});
