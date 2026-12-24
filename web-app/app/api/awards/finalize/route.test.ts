import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const BID_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const TX_HASH = `0x${"a".repeat(64)}`;

const mocks = vi.hoisted(() => ({
  currentUser: { id: "chair-1" } as { id: string } | null,
  authError: null as { message?: string } | null,
  profile: null as Record<string, unknown> | null,
  profileError: null as { code?: string } | null,
  project: null as Record<string, unknown> | null,
  projectError: null as { code?: string } | null,
  bid: null as Record<string, unknown> | null,
  bidError: null as { code?: string } | null,
  bacRecommendation: null as Record<string, unknown> | null,
  bacRecommendationError: null as { code?: string } | null,
  projectUpdateError: null as { code?: string; message?: string } | null,
  winUpdateError: null as { code?: string; message?: string } | null,
  loseUpdateError: null as { code?: string; message?: string } | null,
  projectUpdates: [] as Record<string, unknown>[],
  bidUpdates: [] as { patch: Record<string, unknown>; filters: Record<string, unknown> }[],
}));

vi.mock("@supabase/supabase-js", () => {
  const makeBuilder = (table: string) => {
    const filters: Record<string, unknown> = {};
    let operation: "select" | "update" = "select";
    let patch: Record<string, unknown> = {};

    const resolve = () => {
      if (operation === "update") {
        if (table === "projects") {
          mocks.projectUpdates.push(patch);
          return mocks.projectUpdateError
            ? { data: null, error: mocks.projectUpdateError }
            : { data: { id: mocks.project?.id ?? 7 }, error: null };
        }
        if (table === "bids") {
          mocks.bidUpdates.push({ patch, filters: { ...filters } });
          if (patch.status === "won") {
            return { data: null, error: mocks.winUpdateError };
          }
          return { data: null, error: mocks.loseUpdateError };
        }
        return { data: null, error: null };
      }

      if (table === "profiles") {
        return { data: mocks.profile, error: mocks.profileError };
      }
      if (table === "projects") {
        return { data: mocks.project, error: mocks.projectError };
      }
      if (table === "bids") {
        return { data: mocks.bid, error: mocks.bidError };
      }
      if (table === "bid_bac_recommendations") {
        return {
          data: mocks.bacRecommendation,
          error: mocks.bacRecommendationError,
        };
      }
      return { data: null, error: null };
    };

    const builder: Record<string, unknown> = {
      select: () => builder,
      update: (nextPatch: Record<string, unknown>) => {
        operation = "update";
        patch = nextPatch;
        return builder;
      },
      eq: (column: string, value: unknown) => {
        filters[column] = value;
        return builder;
      },
      neq: (column: string, value: unknown) => {
        filters[`neq:${column}`] = value;
        return builder;
      },
      maybeSingle: async () => resolve(),
      single: async () => resolve(),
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

import { POST } from "@/app/api/awards/finalize/route";

const OFFICIAL_ADDRESS = "0x2222222222222222222222222222222222222222";

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    project_id: 7,
    winning_bid_id: BID_ID,
    award_tx_hash: TX_HASH,
    official_address: OFFICIAL_ADDRESS,
    ...overrides,
  };
}

async function call(body: unknown = validBody()) {
  const response = await POST(
    new NextRequest("http://localhost/api/awards/finalize", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    }),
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
    role_type: "SK_Chairperson",
    approval_status: "approved",
    barangay: "Adia",
    wallet_address: OFFICIAL_ADDRESS,
  };
  mocks.profileError = null;
  mocks.project = {
    id: 7,
    name: "Barangay Sports Fest",
    status: "Approved",
    barangay: "Adia",
    location: "Adia, Agoncillo",
  };
  mocks.projectError = null;
  mocks.bid = {
    id: BID_ID,
    project_id: 7,
    vendor_name: "ABC Trading",
    amount_php: 100000,
  };
  mocks.bidError = null;
  mocks.bacRecommendation = {
    id: "recommendation-1",
    bid_id: BID_ID,
    document_id: "document-1",
  };
  mocks.bacRecommendationError = null;
  mocks.projectUpdateError = null;
  mocks.winUpdateError = null;
  mocks.loseUpdateError = null;
  mocks.projectUpdates = [];
  mocks.bidUpdates = [];
});

describe("POST /api/awards/finalize authorization", () => {
  it("requires an authenticated session", async () => {
    mocks.currentUser = null;

    const { status } = await call();

    expect(status).toBe(401);
    expect(mocks.projectUpdates).toHaveLength(0);
    expect(mocks.bidUpdates).toHaveLength(0);
  });

  it("rejects a same-barangay Treasurer", async () => {
    mocks.profile = {
      ...(mocks.profile ?? {}),
      role_type: "SK_Treasurer",
    };

    const { status, body } = await call();

    expect(status).toBe(403);
    expect(body.error).toContain("cannot award bids");
    expect(mocks.projectUpdates).toHaveLength(0);
  });

  it("rejects an unapproved Chairperson", async () => {
    mocks.profile = {
      ...(mocks.profile ?? {}),
      approval_status: "pending",
    };

    const { status } = await call();

    expect(status).toBe(403);
    expect(mocks.projectUpdates).toHaveLength(0);
  });

  it("rejects an official address that does not match the profile wallet", async () => {
    const { status, body } = await call(
      validBody({
        official_address: "0x3333333333333333333333333333333333333333",
      }),
    );

    expect(status).toBe(403);
    expect(body.error).toContain("does not match your approved profile wallet");
    expect(mocks.projectUpdates).toHaveLength(0);
  });

  it("rejects a project that is not Approved", async () => {
    mocks.project = { ...(mocks.project ?? {}), status: "Proposed" };

    const { status, body } = await call();

    expect(status).toBe(409);
    expect(body.error).toContain("recorded Approved SK Council decision");
    expect(mocks.projectUpdates).toHaveLength(0);
  });

  it("rejects a project in another barangay", async () => {
    mocks.profile = {
      ...(mocks.profile ?? {}),
      barangay: "Bagong Sikat, Agoncillo",
    };

    const { status, body } = await call();

    expect(status).toBe(403);
    expect(body.error).toContain("different barangay");
    expect(mocks.projectUpdates).toHaveLength(0);
  });

  it("rejects a winning bid that belongs to another project", async () => {
    mocks.bid = { ...(mocks.bid ?? {}), project_id: 99 };

    const { status, body } = await call();

    expect(status).toBe(400);
    expect(body.error).toContain("does not belong to this project");
    expect(mocks.projectUpdates).toHaveLength(0);
  });

  it("requires a recorded BAC recommendation before finalizing the award", async () => {
    mocks.bacRecommendation = null;

    const { status, body } = await call();

    expect(status).toBe(409);
    expect(body.error).toContain("signed BAC recommendation must be recorded");
    expect(mocks.projectUpdates).toHaveLength(0);
    expect(mocks.bidUpdates).toHaveLength(0);
  });

  it("returns 500 when the BAC recommendation lookup fails", async () => {
    mocks.bacRecommendationError = { code: "XX000" };

    const { status } = await call();

    expect(status).toBe(500);
    expect(mocks.projectUpdates).toHaveLength(0);
  });
});

describe("POST /api/awards/finalize persisted award behavior", () => {
  it("records the separate award after checking the BAC recommendation and preserves existing bid proposal data", async () => {
    const { status, body } = await call();

    expect(status).toBe(200);
    expect(body).toEqual({
      project_id: 7,
      winning_bid_id: BID_ID,
      status: "Awarded",
    });

    expect(mocks.projectUpdates).toEqual([
      {
        winning_bidder_name: "ABC Trading",
        award_tx_hash: TX_HASH,
        status: "Awarded",
      },
    ]);

    const wonUpdate = mocks.bidUpdates.find(
      (entry) => entry.patch.status === "won",
    );
    const lostUpdate = mocks.bidUpdates.find(
      (entry) => entry.patch.status === "lost",
    );

    expect(wonUpdate?.filters).toEqual({ id: BID_ID });
    expect(lostUpdate?.filters).toEqual({
      project_id: 7,
      "neq:id": BID_ID,
    });
    expect(
      mocks.bidUpdates.every((entry) => Object.keys(entry.patch).length === 1),
    ).toBe(true);
  });

  it("does not treat an award as finalized when the project update fails", async () => {
    mocks.projectUpdateError = { code: "XX000", message: "database offline" };

    const { status } = await call();

    expect(status).toBe(500);
    expect(mocks.bidUpdates).toHaveLength(0);
  });
});
