import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const BID_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const mocks = vi.hoisted(() => ({
  currentUser: { id: "chair-1" } as { id: string } | null,
  authError: null as { message?: string } | null,
  profile: null as Record<string, unknown> | null,
  profileError: null as { code?: string } | null,
  bid: null as Record<string, unknown> | null,
  bidError: null as { code?: string } | null,
  project: null as Record<string, unknown> | null,
  projectError: null as { code?: string } | null,
  rpcResult: null as Record<string, unknown> | null,
  rpcError: null as { code?: string; message?: string } | null,
  rpcCalls: [] as { functionName: string; args: Record<string, unknown> }[],
  uploadError: null as { message?: string } | null,
  cleanupError: null as { message?: string } | null,
  uploads: [] as { bucket: string; path: string; bytes: number }[],
  removals: [] as string[],
  bucketExists: true,
}));

vi.mock("@supabase/supabase-js", () => {
  const makeBuilder = (table: string) => {
    const builder: Record<string, unknown> = {
      select: () => builder,
      eq: () => builder,
      maybeSingle: async () => {
        if (table === "profiles") {
          return { data: mocks.profile, error: mocks.profileError };
        }
        if (table === "bids") {
          return { data: mocks.bid, error: mocks.bidError };
        }
        if (table === "projects") {
          return { data: mocks.project, error: mocks.projectError };
        }
        return { data: null, error: null };
      },
    };
    return builder;
  };

  return {
    createClient: () => ({
      from: (table: string) => makeBuilder(table),
      storage: {
        getBucket: async () => ({
          data: mocks.bucketExists ? { name: "receipts" } : null,
          error: null,
        }),
        createBucket: async () => ({ error: null }),
        from: (bucket: string) => ({
          upload: async (path: string, bytes: Uint8Array) => {
            mocks.uploads.push({
              bucket,
              path,
              bytes: bytes.byteLength,
            });
            return mocks.uploadError
              ? { data: null, error: mocks.uploadError }
              : { data: { path }, error: null };
          },
          remove: async (paths: string[]) => {
            mocks.removals.push(...paths);
            return { data: [], error: mocks.cleanupError };
          },
        }),
      },
      rpc: async (
        functionName: string,
        args: Record<string, unknown>,
      ) => {
        mocks.rpcCalls.push({ functionName, args });
        return { data: mocks.rpcResult, error: mocks.rpcError };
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

import { POST } from "@/app/api/bids/[id]/bac-recommendation/route";

function validForm(overrides: Record<string, string> = {}, includeFile = true) {
  const form = new FormData();
  form.append("bac_author_name", "Synthetic BAC Author");
  form.append("bac_author_role", "BAC Chairperson");
  form.append("recommendation_remarks", "Recommended based on external BAC evaluation.");
  for (const [key, value] of Object.entries(overrides)) {
    form.set(key, value);
  }
  if (includeFile) {
    form.append(
      "file",
      new File(["signed recommendation"], "bac-recommendation.pdf", {
        type: "application/pdf",
      }),
    );
  }
  return form;
}

async function call(form: FormData, id = BID_ID) {
  const response = await POST(
    new NextRequest(`http://localhost/api/bids/${id}/bac-recommendation`, {
      method: "POST",
      body: form,
    }),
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
    barangay: "Adia, Agoncillo",
    full_name: "Synthetic Chairperson",
  };
  mocks.profileError = null;
  mocks.bid = {
    id: BID_ID,
    project_id: 7,
    status: "pending",
    vendor_name: "ABC Trading",
  };
  mocks.bidError = null;
  mocks.project = {
    id: 7,
    name: "Barangay Sports Fest",
    status: "Approved",
    barangay: "Adia",
    location: "Adia, Agoncillo",
  };
  mocks.projectError = null;
  mocks.rpcResult = {
    recommendation: { id: "recommendation-1", bid_id: BID_ID },
    document: { id: "document-1", file_name: "bac-recommendation.pdf" },
    bid: { id: BID_ID, status: "recommended" },
  };
  mocks.rpcError = null;
  mocks.rpcCalls = [];
  mocks.uploadError = null;
  mocks.cleanupError = null;
  mocks.uploads = [];
  mocks.removals = [];
  mocks.bucketExists = true;
});

describe("POST /api/bids/[id]/bac-recommendation authorization", () => {
  it("requires an authenticated session", async () => {
    mocks.currentUser = null;

    const { status } = await call(validForm());

    expect(status).toBe(401);
    expect(mocks.uploads).toHaveLength(0);
    expect(mocks.rpcCalls).toHaveLength(0);
  });

  it("rejects a Treasurer even with approved same-barangay membership", async () => {
    mocks.profile = {
      ...(mocks.profile ?? {}),
      role_type: "SK_Treasurer",
    };

    const { status, body } = await call(validForm());

    expect(status).toBe(403);
    expect(body.error).toContain("Only an approved SK Chairperson");
    expect(mocks.uploads).toHaveLength(0);
    expect(mocks.rpcCalls).toHaveLength(0);
  });

  it("rejects an unapproved Chairperson", async () => {
    mocks.profile = {
      ...(mocks.profile ?? {}),
      approval_status: "pending",
    };

    const { status } = await call(validForm());

    expect(status).toBe(403);
    expect(mocks.uploads).toHaveLength(0);
  });

  it("rejects a malformed bid reference before loading data", async () => {
    const { status, body } = await call(validForm(), "not-a-bid");

    expect(status).toBe(400);
    expect(body.error).toContain("Invalid bid reference");
    expect(mocks.rpcCalls).toHaveLength(0);
  });
});

describe("POST /api/bids/[id]/bac-recommendation validation and scope", () => {
  it("requires a signed document file", async () => {
    const { status, body } = await call(validForm({}, false));

    expect(status).toBe(400);
    expect(body.error).toContain("signed BAC recommendation document is required");
    expect(mocks.uploads).toHaveLength(0);
  });

  it.each([
    ["BAC author name", { bac_author_name: "  " }],
    ["BAC role", { bac_author_role: "" }],
    ["remarks length", { recommendation_remarks: "x".repeat(1001) }],
  ])("rejects invalid %s", async (_label, overrides) => {
    const { status } = await call(validForm(overrides));

    expect(status).toBe(400);
    expect(mocks.uploads).toHaveLength(0);
    expect(mocks.rpcCalls).toHaveLength(0);
  });

  it("rejects an unsupported recommendation file type", async () => {
    const form = validForm({}, false);
    form.append(
      "file",
      new File(["plain text"], "recommendation.txt", { type: "text/plain" }),
    );

    const { status, body } = await call(form);

    expect(status).toBe(400);
    expect(body.error).toContain("PDF, JPEG, PNG, or WebP");
    expect(mocks.uploads).toHaveLength(0);
  });

  it("returns 404 for a missing bid", async () => {
    mocks.bid = null;

    const { status } = await call(validForm());

    expect(status).toBe(404);
    expect(mocks.uploads).toHaveLength(0);
  });

  it("rejects a project in another barangay", async () => {
    mocks.project = {
      ...(mocks.project ?? {}),
      barangay: "Bagong Sikat",
      location: "Bagong Sikat, Agoncillo",
    };

    const { status, body } = await call(validForm());

    expect(status).toBe(403);
    expect(body.error).toContain("own barangay");
    expect(mocks.uploads).toHaveLength(0);
  });

  it.each(["Proposed", "Rejected", "Awarded"])(
    "rejects a project with status %s",
    async (statusValue) => {
      mocks.project = { ...(mocks.project ?? {}), status: statusValue };

      const { status } = await call(validForm());

      expect(status).toBe(409);
      expect(mocks.uploads).toHaveLength(0);
    },
  );

  it.each(["won", "lost", "withdrawn"])(
    "rejects a bid with status %s",
    async (statusValue) => {
      mocks.bid = { ...(mocks.bid ?? {}), status: statusValue };

      const { status } = await call(validForm());

      expect(status).toBe(409);
      expect(mocks.uploads).toHaveLength(0);
      expect(mocks.rpcCalls).toHaveLength(0);
    },
  );
});

describe("POST /api/bids/[id]/bac-recommendation persistence", () => {
  it("uploads to the bid-specific private path and records separate attribution", async () => {
    const { status, body } = await call(validForm());

    expect(status).toBe(201);
    expect(body.data.recommendation).toEqual({
      id: "recommendation-1",
      bid_id: BID_ID,
    });

    expect(mocks.uploads).toHaveLength(1);
    expect(mocks.uploads[0].bucket).toBe("receipts");
    expect(mocks.uploads[0].path).toMatch(
      new RegExp(`^chair-1/bac-recommendations/${BID_ID}/[0-9a-f-]+-bac-recommendation\\.pdf$`),
    );

    expect(mocks.rpcCalls).toHaveLength(1);
    expect(mocks.rpcCalls[0].functionName).toBe("record_bac_recommendation");
    expect(mocks.rpcCalls[0].args).toMatchObject({
      p_bid_id: BID_ID,
      p_barangay: "Adia, Agoncillo",
      p_bac_author_name: "Synthetic BAC Author",
      p_bac_author_role: "BAC Chairperson",
      p_recommendation_remarks:
        "Recommended based on external BAC evaluation.",
      p_recorded_by: "chair-1",
      p_storage_path: mocks.uploads[0].path,
      p_file_name: "bac-recommendation.pdf",
      p_mime_type: "application/pdf",
      p_size_bytes: 21,
    });
    expect(mocks.rpcCalls[0].args.p_sha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it("allows recording a signed recommendation for a legacy recommended bid", async () => {
    mocks.bid = { ...(mocks.bid ?? {}), status: "recommended" };

    const { status } = await call(validForm());

    expect(status).toBe(201);
    expect(mocks.uploads).toHaveLength(1);
    expect(mocks.rpcCalls).toHaveLength(1);
  });

  it("removes the uploaded file when the database rejects a duplicate", async () => {
    mocks.rpcError = {
      code: "P0001",
      message: "BAC_RECOMMENDATION_ALREADY_RECORDED",
    };

    const { status, body } = await call(validForm());

    expect(status).toBe(409);
    expect(body.error).toContain("already recorded");
    expect(mocks.removals).toEqual([mocks.uploads[0].path]);
  });

  it("does not call the database when the storage upload fails", async () => {
    mocks.uploadError = { message: "storage offline" };

    const { status, body } = await call(validForm());

    expect(status).toBe(500);
    expect(body.error).toContain("Failed to upload");
    expect(mocks.rpcCalls).toHaveLength(0);
    expect(mocks.removals).toHaveLength(0);
  });
});
