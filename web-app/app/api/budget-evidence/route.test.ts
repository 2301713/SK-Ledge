import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;

const PPA_ID = "11111111-1111-4111-8111-111111111111";
const ALLOCATION_ID = "22222222-2222-4222-8222-222222222222";
const CONTRACT = "0x" + "1".repeat(40);
const TX_HASH = "0x" + "a".repeat(64);

const state = vi.hoisted(() => ({
  currentUser: { id: "official-1" } as { id: string } | null,
  authError: null as { message?: string } | null,
  profile: null as Row | null,
  profileError: null as { code?: string } | null,
  ppas: [] as Row[],
  allocations: [] as Row[],
  documents: [] as Row[],
  dbErrors: {} as Record<string, { code?: string; message?: string } | null>,
  uploadErrorAt: -1,
  uploads: [] as { bucket: string; path: string; bytes: number }[],
  removals: [] as string[],
  removeError: null as { message: string } | null,
  rpcError: null as { code?: string; message?: string } | null,
  rpcCalls: [] as { name: string; params: Row }[],
  bucketExists: true,
  bucketError: null as { message: string } | null,
}));

vi.mock("@supabase/supabase-js", () => {
  const makeBuilder = (table: string) => {
    const filters: Row = {};

    const rowsFor = () => {
      if (table === "abyip_ppas") return state.ppas;
      if (table === "allocations") return state.allocations;
      if (table === "documents") return state.documents;
      return [];
    };

    const resolve = () => {
      if (table === "profiles") {
        return { data: state.profile, error: state.profileError };
      }
      if (state.dbErrors[table]) {
        return { data: null, error: state.dbErrors[table] };
      }
      const rows = rowsFor().filter((row) =>
        Object.entries(filters).every(([key, value]) => {
          if (value === null) return row[key] == null;
          return String(row[key]) === String(value);
        }),
      );
      return { data: rows, error: null };
    };

    const builder: Record<string, unknown> = {
      select: () => builder,
      eq: (column: string, value: unknown) => {
        filters[column] = value;
        return builder;
      },
      order: () => builder,
      maybeSingle: async () => {
        const result = resolve();
        if (Array.isArray(result.data)) {
          return { data: result.data[0] ?? null, error: result.error };
        }
        return result;
      },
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
      rpc: async (name: string, params: Row) => {
        state.rpcCalls.push({ name, params });
        if (state.rpcError) {
          return { data: null, error: state.rpcError };
        }
        const paths = (params.p_storage_paths as string[]) ?? [];
        return {
          data: {
            parent_type: params.p_parent_type,
            parent_id: params.p_parent_id,
            documents: paths.map((_, index) => ({
              id: `doc-${index + 1}`,
              document_kind:
                params.p_parent_type === "abyip"
                  ? "abyip_budget_support"
                  : "allocation_support",
              file_name: (params.p_file_names as string[])[index],
              evidence_label: params.p_label,
              sha256: (params.p_sha256 as string[])[index],
            })),
          },
          error: null,
        };
      },
      storage: {
        getBucket: async () => {
          if (state.bucketError) {
            throw new Error(state.bucketError.message);
          }
          return {
            data: state.bucketExists ? { name: "receipts" } : null,
            error: null,
          };
        },
        createBucket: async () => ({ error: null }),
        from: (bucket: string) => ({
          upload: async (path: string, bytes: Uint8Array) => {
            const index = state.uploads.length;
            state.uploads.push({ bucket, path, bytes: bytes.byteLength });
            if (index === state.uploadErrorAt) {
              return { data: null, error: { message: "storage offline" } };
            }
            return { data: { path }, error: null };
          },
          remove: async (paths: string[]) => {
            state.removals.push(...paths);
            return { data: [], error: state.removeError };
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
        data: { user: state.currentUser },
        error: state.authError,
      }),
    },
  }),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [], set: () => {} }),
}));

import { GET, POST } from "@/app/api/budget-evidence/route";

function docFile(
  contents: BlobPart[] = ["supporting document bytes"],
  name = "evidence.pdf",
  type = "application/pdf",
) {
  return new File(contents, name, { type });
}

function evidenceForm(
  parentType: "abyip" | "allocation",
  overrides: Record<string, string> = {},
  files: File[] = [docFile()],
) {
  const form = new FormData();
  const fields: Record<string, string> = {
    parent_type: parentType,
    parent_id: parentType === "abyip" ? PPA_ID : ALLOCATION_ID,
    ...(parentType === "allocation"
      ? {
          contract_address: CONTRACT,
          blockchain_tx_hash: TX_HASH,
          blockchain_record_id: "42",
        }
      : {}),
    ...overrides,
  };
  for (const [key, value] of Object.entries(fields)) {
    if (value !== "") form.append(key, value);
  }
  for (const file of files) form.append("files", file);
  return form;
}

async function callPost(form: FormData) {
  const response = await POST(
    new NextRequest("http://localhost/api/budget-evidence", {
      method: "POST",
      body: form,
    }),
  );
  return { status: response.status, body: await response.json() };
}

async function callGet(parentType = "abyip", parentId = PPA_ID) {
  const response = await GET(
    new NextRequest(
      `http://localhost/api/budget-evidence?parent_type=${parentType}&parent_id=${parentId}`,
    ),
  );
  return { status: response.status, body: await response.json() };
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");
  vi.stubEnv("NEXT_PUBLIC_CONTRACT_ADDRESS", CONTRACT);

  state.currentUser = { id: "official-1" };
  state.authError = null;
  state.profile = {
    role_type: "SK_Chairperson",
    approval_status: "approved",
    barangay: "Adia",
  };
  state.profileError = null;
  state.ppas = [
    {
      id: PPA_ID,
      barangay: "Adia, Agoncillo",
      reference_code: "ABYIP-01",
      title: "Youth Training",
      budget_year: 2027,
      total_budget: 50000,
    },
  ];
  state.allocations = [
    {
      id: ALLOCATION_ID,
      barangay: "Adia, Agoncillo",
      purpose: "Youth training allocation",
      amount: 50000,
      contract_address: CONTRACT,
      blockchain_tx_hash: TX_HASH,
      blockchain_record_id: 42,
      created_at: "2026-12-16T09:00:00.000Z",
    },
  ];
  state.documents = [];
  state.dbErrors = {};
  state.uploadErrorAt = -1;
  state.uploads = [];
  state.removals = [];
  state.removeError = null;
  state.rpcError = null;
  state.rpcCalls = [];
  state.bucketExists = true;
  state.bucketError = null;
});

describe("POST /api/budget-evidence authorization", () => {
  it("requires a session", async () => {
    state.currentUser = null;
    const { status, body } = await callPost(evidenceForm("abyip"));
    expect(status).toBe(401);
    expect(body.error).toContain("Unauthenticated");
  });

  it("rejects unapproved profiles and roles that cannot attach evidence", async () => {
    state.profile = {
      role_type: "SK_Chairperson",
      approval_status: "pending",
      barangay: "Adia",
    };
    expect((await callPost(evidenceForm("abyip"))).status).toBe(403);

    state.profile = {
      role_type: "Vendor",
      approval_status: "approved",
      barangay: "Adia",
    };
    expect((await callPost(evidenceForm("abyip"))).status).toBe(403);

    state.rpcCalls = [];
    state.profile = {
      role_type: "SK_Chairperson",
      approval_status: "approved",
      barangay: "Adia",
    };
    const treasurerOnly = await callPost(evidenceForm("allocation"));
    expect(treasurerOnly.status).toBe(403);
    expect(treasurerOnly.body.error).toContain("Only an approved SK Treasurer");
    expect(state.rpcCalls).toHaveLength(0);

    state.profile = {
      role_type: "SK_Treasurer",
      approval_status: "approved",
      barangay: "Adia",
    };
    const chairOnly = await callPost(evidenceForm("abyip"));
    expect(chairOnly.status).toBe(403);
    expect(chairOnly.body.error).toContain("Only an approved SK Chairperson");
    expect(state.rpcCalls).toHaveLength(0);
  });
});

describe("POST /api/budget-evidence validation and parent verification", () => {
  it("rejects malformed parent type and ids", async () => {
    const badType = await callPost(evidenceForm("abyip", { parent_type: "expense" }));
    expect(badType.status).toBe(400);
    expect(badType.body.error).toContain("Invalid parent record type");

    const badId = await callPost(evidenceForm("abyip", { parent_id: "abc" }));
    expect(badId.status).toBe(400);
    expect(badId.body.error).toContain("valid parent record reference");
  });

  it("verifies the ABYIP parent exists and belongs to the caller's barangay", async () => {
    state.ppas = [];
    const missing = await callPost(evidenceForm("abyip"));
    expect(missing.status).toBe(404);
    expect(missing.body.error).toContain("ABYIP PPA record was not found");

    state.ppas = [
      {
        id: PPA_ID,
        barangay: "Bagong Sikat, Agoncillo",
        reference_code: "ABYIP-01",
        title: "Youth Training",
        budget_year: 2027,
        total_budget: 50000,
      },
    ];
    const cross = await callPost(evidenceForm("abyip"));
    expect(cross.status).toBe(403);
    expect(cross.body.error).toContain("own barangay");
    expect(state.uploads).toHaveLength(0);
  });

  it("rejects invalid allocation identity, wrong barangay, and inactive contract before upload", async () => {
    state.profile = {
      role_type: "SK_Treasurer",
      approval_status: "approved",
      barangay: "Adia",
    };

    const missing = await callPost(
      evidenceForm("allocation", { parent_id: "33333333-3333-4333-8333-333333333333" }),
    );
    expect(missing.status).toBe(404);

    const badTx = await callPost(
      evidenceForm("allocation", { blockchain_tx_hash: "0x" + "b".repeat(64) }),
    );
    expect(badTx.status).toBe(400);
    expect(badTx.body.error).toContain("ledger identity could not be verified");

    const badRecordId = await callPost(
      evidenceForm("allocation", { blockchain_record_id: "99" }),
    );
    expect(badRecordId.status).toBe(400);

    const badContract = await callPost(
      evidenceForm("allocation", { contract_address: "0x" + "2".repeat(40) }),
    );
    expect(badContract.status).toBe(400);
    expect(badContract.body.error).toContain("does not match this deployment");

    state.allocations = [
      {
        ...state.allocations[0],
        contract_address: "0x" + "2".repeat(40),
      },
    ];
    const inactiveContract = await callPost(evidenceForm("allocation"));
    expect(inactiveContract.status).toBe(400);
    expect(inactiveContract.body.error).toContain("active contract");

    state.allocations = [
      { ...state.allocations[0], barangay: "Bagong Sikat, Agoncillo" },
    ];
    const cross = await callPost(evidenceForm("allocation"));
    expect(cross.status).toBe(403);
    expect(cross.body.error).toContain("own barangay");
    expect(state.uploads).toHaveLength(0);
    expect(state.rpcCalls).toHaveLength(0);
  });

  it("rejects missing, excessive, or unsupported files before upload", async () => {
    const none = await callPost(evidenceForm("abyip", {}, []));
    expect(none.status).toBe(400);
    expect(none.body.error).toContain("at least one supporting document");

    const txt = await callPost(
      evidenceForm("abyip", {}, [docFile(["hello"], "notes.txt", "text/plain")]),
    );
    expect(txt.status).toBe(400);
    expect(txt.body.error).toContain("PDF, JPEG, PNG, or WebP");

    const tooMany = await callPost(
      evidenceForm(
        "abyip",
        {},
        Array.from({ length: 6 }, (_, index) =>
          docFile([String(index)], `file-${index}.pdf`),
        ),
      ),
    );
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.error).toContain("up to 5");
    expect(state.uploads).toHaveLength(0);
  });
});

describe("POST /api/budget-evidence attachment and failures", () => {
  it("attaches multiple private documents to an ABYIP PPA", async () => {
    const { status, body } = await callPost(
      evidenceForm(
        "abyip",
        { label: " Approved ABYIP page " },
        [
          docFile(["first"], "abyip-page.pdf", "application/pdf"),
          docFile(["second"], "resolution.png", "image/png"),
        ],
      ),
    );

    expect(status).toBe(201);
    expect(body.data.documents).toHaveLength(2);
    expect(state.uploads).toHaveLength(2);
    expect(state.uploads[0].bucket).toBe("receipts");
    expect(state.uploads[0].path).toMatch(/^official-1\/[0-9a-f-]+-abyip-page\.pdf$/);
    expect(state.rpcCalls).toHaveLength(1);
    expect(state.rpcCalls[0].name).toBe("attach_budget_evidence");
    expect(state.rpcCalls[0].params).toMatchObject({
      p_parent_type: "abyip",
      p_parent_id: PPA_ID,
      p_contract_address: null,
      p_blockchain_tx_hash: null,
      p_blockchain_record_id: null,
      p_label: "Approved ABYIP page",
      p_uploaded_by: "official-1",
    });
  });

  it("attaches documents to an existing allocation without changing amounts", async () => {
    state.profile = {
      role_type: "SK_Treasurer",
      approval_status: "approved",
      barangay: "Adia",
    };

    const { status, body } = await callPost(
      evidenceForm("allocation", { label: "Allocation source" }),
    );

    expect(status).toBe(201);
    expect(body.data.documents).toHaveLength(1);
    expect(state.rpcCalls[0].params).toMatchObject({
      p_parent_type: "allocation",
      p_parent_id: ALLOCATION_ID,
      p_contract_address: CONTRACT,
      p_blockchain_tx_hash: TX_HASH,
      p_blockchain_record_id: 42,
      p_label: "Allocation source",
      p_uploaded_by: "official-1",
    });
    expect(state.allocations[0].amount).toBe(50000);
  });

  it("cleans up earlier uploads when a later upload fails and does not call the RPC", async () => {
    state.uploadErrorAt = 1;
    const { status, body } = await callPost(
      evidenceForm("abyip", {}, [
        docFile(["first"], "first.pdf"),
        docFile(["second"], "second.pdf"),
      ]),
    );

    expect(status).toBe(500);
    expect(body.error).toContain("No evidence was saved");
    expect(state.rpcCalls).toHaveLength(0);
    expect(state.removals).toEqual([state.uploads[0].path]);
  });

  it("removes uploaded files and maps a save failure", async () => {
    state.rpcError = { code: "23505" };
    const { status, body } = await callPost(evidenceForm("abyip"));

    expect(status).toBe(409);
    expect(body.error).toContain("already attached");
    expect(body.cleanup).toBe("completed");
    expect(state.removals).toEqual([state.uploads[0].path]);
  });

  it("maps RPC authorization and barangay errors clearly", async () => {
    state.rpcError = {
      message: "BUDGET_EVIDENCE_ACTOR_NOT_AUTHORIZED",
    };
    const roleError = await callPost(evidenceForm("abyip"));
    expect(roleError.status).toBe(403);
    expect(roleError.body.error).toContain("Only an approved SK Chairperson");

    state.rpcError = {
      message: "BUDGET_EVIDENCE_PARENT_BARANGAY_MISMATCH",
    };
    const cross = await callPost(evidenceForm("abyip"));
    expect(cross.status).toBe(403);
    expect(cross.body.error).toContain("own barangay");

    state.rpcError = {
      message: "BUDGET_EVIDENCE_ALLOCATION_UNVERIFIED",
    };
    state.profile = {
      role_type: "SK_Treasurer",
      approval_status: "approved",
      barangay: "Adia",
    };
    const ledger = await callPost(evidenceForm("allocation"));
    expect(ledger.status).toBe(400);
    expect(ledger.body.error).toContain("ledger identity");
  });

  it("reports cleanup failures instead of hiding uploaded files", async () => {
    state.rpcError = { message: "BUDGET_EVIDENCE_INVALID_DOCUMENTS" };
    state.removeError = { message: "storage unavailable" };
    const cleanup = await callPost(evidenceForm("abyip"));
    expect(cleanup.status).toBe(500);
    expect(cleanup.body.cleanup).toBe("failed");
    expect(cleanup.body.error).toContain("could not be cleaned up");
  });
});

describe("GET /api/budget-evidence", () => {
  it("lists evidence documents for the parent record", async () => {
    state.documents = [
      {
        id: "doc-1",
        document_kind: "abyip_budget_support",
        abyip_ppa_id: PPA_ID,
        evidence_label: "Approved page",
        file_name: "page.pdf",
        mime_type: "application/pdf",
        size_bytes: 100,
        sha256: "a".repeat(64),
        created_at: "2026-12-16T09:00:00.000Z",
      },
      {
        id: "doc-2",
        document_kind: "allocation_support",
        allocation_id: ALLOCATION_ID,
        file_name: "source.pdf",
      },
    ];

    const { status, body } = await callGet();
    expect(status).toBe(200);
    expect(body.data.parent_type).toBe("abyip");
    expect(body.data.parent_id).toBe(PPA_ID);
    expect(body.data.documents).toHaveLength(1);
    expect(body.data.documents[0].evidence_label).toBe("Approved page");
  });

  it("lets oversight roles read another barangay's parent but blocks scoped SK roles", async () => {
    state.profile = {
      role_type: "COA",
      approval_status: "approved",
      barangay: null,
    };
    expect((await callGet()).status).toBe(200);
    expect((await callGet("allocation", ALLOCATION_ID)).status).toBe(200);

    state.profile = {
      role_type: "SK_Treasurer",
      approval_status: "approved",
      barangay: "Bagong Sikat, Agoncillo",
    };
    const cross = await callGet();
    expect(cross.status).toBe(403);
    expect(cross.body.error).toContain("different barangay");
  });

  it("requires an approved viewer role and rejects invalid or missing parents", async () => {
    state.currentUser = null;
    expect((await callGet()).status).toBe(401);

    state.currentUser = { id: "official-1" };
    state.profile = {
      role_type: "Vendor",
      approval_status: "approved",
      barangay: "Adia",
    };
    expect((await callGet()).status).toBe(403);

    state.profile = {
      role_type: "SK_Chairperson",
      approval_status: "approved",
      barangay: "Adia",
    };
    expect((await callGet("expense")).status).toBe(400);

    state.ppas = [];
    expect((await callGet()).status).toBe(404);

    state.dbErrors = { abyip_ppas: { code: "XX000" } };
    expect((await callGet()).status).toBe(500);
  });
});
