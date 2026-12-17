import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;

const state = vi.hoisted(() => ({
  currentUser: { id: "sk-1" } as { id: string } | null,
  authError: null as { message?: string } | null,
  profile: null as Row | null,
  profileError: null as { code?: string } | null,
  rows: [] as Row[],
  queryError: null as { code?: string } | null,
  queries: [] as Row[],
}));

vi.mock("@supabase/supabase-js", () => {
  const makeBuilder = (table: string) => {
    const filters: Row = {};
    const range: Row = {};
    let limitValue: number | null = null;
    let orderBy: { column: string; ascending: boolean } | null = null;

    const resolve = () => {
      if (table === "profiles") {
        return { data: state.profile, error: state.profileError };
      }

      if (state.queryError) {
        return { data: null, error: state.queryError };
      }

      let rows = state.rows.filter((row) => {
        if (filters.barangay !== undefined && row.barangay !== filters.barangay) {
          return false;
        }
        if (
          range.gte !== undefined &&
          String(row.received_date) < String(range.gte)
        ) {
          return false;
        }
        if (
          range.lte !== undefined &&
          String(row.received_date) > String(range.lte)
        ) {
          return false;
        }
        return true;
      });

      if (orderBy) {
        const { column, ascending } = orderBy;
        rows = rows.slice().sort((a, b) => {
          const left = String(a[column]);
          const right = String(b[column]);
          return ascending
            ? left.localeCompare(right)
            : right.localeCompare(left);
        });
      }

      if (limitValue !== null) {
        rows = rows.slice(0, limitValue);
      }

      return {
        data: rows.map((row) => ({
          received_date: row.received_date,
          amount_centavos: row.amount_centavos,
        })),
        error: null,
      };
    };

    const builder: Record<string, unknown> = {
      select: () => builder,
      eq: (column: string, value: unknown) => {
        filters[column] = value;
        return builder;
      },
      gte: (column: string, value: unknown) => {
        range.gte = value;
        filters.gte = [column, value];
        return builder;
      },
      lte: (column: string, value: unknown) => {
        range.lte = value;
        filters.lte = [column, value];
        return builder;
      },
      order: (column: string, options?: { ascending?: boolean }) => {
        if (!orderBy) {
          orderBy = { column, ascending: options?.ascending !== false };
        }
        return builder;
      },
      limit: (value: number) => {
        limitValue = value;
        filters.limit = value;
        return builder;
      },
      maybeSingle: async () => {
        const result = resolve();
        if (result.error) return { data: null, error: result.error };
        return { data: result.data ?? null, error: null };
      },
      then: (
        onFulfilled: (value: unknown) => unknown,
        onRejected?: (reason: unknown) => unknown,
      ) => {
        if (table === "received_funds") state.queries.push(filters);
        return Promise.resolve(resolve()).then(onFulfilled, onRejected);
      },
    };

    return builder;
  };

  return {
    createClient: () => ({
      from: (table: string) => makeBuilder(table),
    }),
  };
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

import { GET } from "@/app/api/reports/received-funds/route";

async function callGet(query = "from=2026-01-01&to=2026-03-31") {
  const response = await GET(
    new NextRequest(
      `http://localhost/api/reports/received-funds${query ? `?${query}` : ""}`,
    ),
  );
  return { status: response.status, body: await response.json() };
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");

  state.currentUser = { id: "sk-1" };
  state.authError = null;
  state.profile = {
    id: "sk-1",
    role_type: "SK_Treasurer",
    approval_status: "approved",
    barangay: "Adia, Agoncillo",
  };
  state.profileError = null;
  state.queryError = null;
  state.queries = [];
  state.rows = [
    {
      barangay: "Adia, Agoncillo",
      received_date: "2026-01-15",
      amount_centavos: 2500050,
      source: "Private source text",
    },
    {
      barangay: "Adia, Agoncillo",
      received_date: "2026-03-31",
      amount_centavos: 100000,
      source: "Another private source",
    },
    {
      barangay: "Bagong Sikat, Agoncillo",
      received_date: "2026-02-01",
      amount_centavos: 999999,
      source: "Other barangay",
    },
  ];
});

describe("GET /api/reports/received-funds", () => {
  it("returns only the official's barangay entries for the period with date and amount", async () => {
    const { status, body } = await callGet();

    expect(status).toBe(200);
    expect(body.data).toEqual([
      { received_date: "2026-03-31", amount_centavos: 100000 },
      { received_date: "2026-01-15", amount_centavos: 2500050 },
    ]);
    expect(body.data.every((row: Row) => row.source === undefined)).toBe(true);
    expect(body.meta).toMatchObject({
      count: 2,
      total_recorded_centavos: 2600050,
      truncated: false,
      barangay: "Adia, Agoncillo",
      from: "2026-01-01",
      to: "2026-03-31",
    });
  });

  it("queries received_date boundaries inclusively for the own barangay", async () => {
    await callGet();

    expect(state.queries).toHaveLength(1);
    expect(state.queries[0]).toMatchObject({
      barangay: "Adia, Agoncillo",
      gte: ["received_date", "2026-01-01"],
      lte: ["received_date", "2026-03-31"],
    });
  });

  it("includes entries on both boundary dates and excludes adjacent dates", async () => {
    state.rows = [
      { barangay: "Adia, Agoncillo", received_date: "2025-12-31", amount_centavos: 1 },
      { barangay: "Adia, Agoncillo", received_date: "2026-01-01", amount_centavos: 10 },
      { barangay: "Adia, Agoncillo", received_date: "2026-03-31", amount_centavos: 20 },
      { barangay: "Adia, Agoncillo", received_date: "2026-04-01", amount_centavos: 30 },
    ];

    const { status, body } = await callGet();

    expect(status).toBe(200);
    expect(body.data.map((row: Row) => row.received_date)).toEqual([
      "2026-03-31",
      "2026-01-01",
    ]);
    expect(body.meta.total_recorded_centavos).toBe(30);
  });

  it("returns zero total for an empty period", async () => {
    state.rows = [];

    const { status, body } = await callGet();

    expect(status).toBe(200);
    expect(body.data).toEqual([]);
    expect(body.meta).toMatchObject({
      count: 0,
      total_recorded_centavos: 0,
      truncated: false,
    });
  });

  it("sums multiple entries for the period", async () => {
    state.rows = [
      { barangay: "Adia, Agoncillo", received_date: "2026-01-02", amount_centavos: 101 },
      { barangay: "Adia, Agoncillo", received_date: "2026-02-02", amount_centavos: 202 },
      { barangay: "Adia, Agoncillo", received_date: "2026-03-02", amount_centavos: 303 },
    ];

    const { body } = await callGet();

    expect(body.meta.count).toBe(3);
    expect(body.meta.total_recorded_centavos).toBe(606);
  });

  it("flags truncation when the entry cap is reached", async () => {
    state.rows = Array.from({ length: 500 }, (_, index) => ({
      barangay: "Adia, Agoncillo",
      received_date: "2026-02-01",
      amount_centavos: 1,
    }));
    (state.rows[0] as Row).amount_centavos = 1;

    const { body } = await callGet();

    expect(body.meta.count).toBe(500);
    expect(body.meta.total_recorded_centavos).toBe(500);
    expect(body.meta.truncated).toBe(true);
  });

  it("never returns another barangay's rows to an SK official", async () => {
    state.profile = {
      ...state.profile,
      barangay: "Bagong Sikat, Agoncillo",
    };

    const { status, body } = await callGet();

    expect(status).toBe(200);
    expect(body.data).toEqual([
      { received_date: "2026-02-01", amount_centavos: 999999 },
    ]);
    expect(body.meta.total_recorded_centavos).toBe(999999);
    expect(state.queries[0].barangay).toBe("Bagong Sikat, Agoncillo");
  });

  it("allows an approved Chairperson for their own barangay", async () => {
    state.profile = { ...state.profile, role_type: "SK_Chairperson" };

    const { status, body } = await callGet();

    expect(status).toBe(200);
    expect(body.meta.barangay).toBe("Adia, Agoncillo");
  });

  it.each([
    ["COA", "approved"],
    ["Admin", "approved"],
    ["SK_Federation", "approved"],
    ["Vendor", "approved"],
    ["SK_Treasurer", "pending"],
    ["SK_Chairperson", "pending"],
  ])("rejects role %s with approval %s", async (role, approval) => {
    state.profile = {
      ...state.profile,
      role_type: role,
      approval_status: approval,
      barangay: "Adia, Agoncillo",
    };

    const { status, body } = await callGet();

    expect(status).toBe(403);
    expect(body.error).toBeTruthy();
    expect(state.queries).toHaveLength(0);
  });

  it("requires an approved SK profile with a valid barangay", async () => {
    state.profile = { ...state.profile, barangay: "Unknown Place" };
    const invalidBarangay = await callGet();
    expect(invalidBarangay.status).toBe(403);

    state.profile = null;
    const missingProfile = await callGet();
    expect(missingProfile.status).toBe(403);
  });

  it("requires a session", async () => {
    state.currentUser = null;
    const { status } = await callGet();
    expect(status).toBe(401);
  });

  it.each([
    "",
    "from=2026-01-01",
    "to=2026-03-31",
    "from=2026-02-30&to=2026-03-31",
    "from=not-a-date&to=2026-03-31",
    "from=2026-04-01&to=2026-03-31",
  ])("rejects invalid period %s without querying", async (query) => {
    const { status, body } = await callGet(query);

    expect(status).toBe(400);
    expect(body.error).toContain("Invalid date range");
    expect(state.queries).toHaveLength(0);
  });

  it("returns an explicit error when received funds cannot be loaded", async () => {
    state.queryError = { code: "XX000" };

    const { status, body } = await callGet();

    expect(status).toBe(500);
    expect(body.error).toContain("Failed to load received funds");
    expect(body.data).toBeUndefined();
  });
});
