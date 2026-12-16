import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;

const PPA_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_PPA_ID = "33333333-3333-4333-8333-333333333333";
const FUND_ID = "44444444-4444-4444-8444-444444444444";
const DOC_ID = "55555555-5555-4555-8555-555555555555";

const state = vi.hoisted(() => ({
  currentUser: { id: "treasurer-1" } as { id: string } | null,
  authError: null as { message?: string } | null,
  profile: null as Row | null,
  profileError: null as { code?: string } | null,
  projects: [] as Row[],
  ppas: [] as Row[],
  receivedFunds: [] as Row[],
  documents: [] as Row[],
  dbErrors: {} as Record<string, { code?: string; message?: string } | null>,
  uploadError: null as { message: string } | null,
  removeError: null as { message: string } | null,
  rpcError: null as { code?: string; message?: string } | null,
  rpcResult: null as unknown,
  uploads: [] as {
    bucket: string;
    path: string;
    bytes: number;
    contentType: unknown;
  }[],
  removals: [] as string[],
  rpcCalls: [] as { name: string; params: Row }[],
  bucketExists: true,
}));

vi.mock("@supabase/supabase-js", () => {
  const makeBuilder = (table: string) => {
    const filters: Row = {};
    let inFilter: { column: string; values: unknown[] } | null = null;

    const rowsFor = () => {
      if (table === "projects") return state.projects;
      if (table === "abyip_ppas") return state.ppas;
      if (table === "received_funds") return state.receivedFunds;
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
        Object.entries(filters).every(
          ([key, value]) => String(row[key]) === String(value),
        ),
      );

      const matched = inFilter
        ? rows.filter((row) =>
            inFilter!.values.some(
              (value) => String(row[inFilter!.column]) === String(value),
            ),
          )
        : rows;

      return { data: matched, error: null };
    };

    const builder: Record<string, unknown> = {
      select: () => builder,
      eq: (column: string, value: unknown) => {
        filters[column] = value;
        return builder;
      },
      in: (column: string, values: unknown[]) => {
        inFilter = { column, values };
        return builder;
      },
      order: () => builder,
      maybeSingle: async () => {
        const result = resolve();
        if (result.error) return { data: null, error: result.error };
        const rows = Array.isArray(result.data) ? result.data : [];
        const row =
          table === "profiles"
            ? result.data
            : rows.find((candidate) =>
                Object.entries(filters).every(
                  ([key, value]) =>
                    String(candidate[key]) === String(value),
                ),
              );
        return { data: row ?? null, error: null };
      },
      then: (
        onFulfilled: (value: unknown) => unknown,
        onRejected?: (reason: unknown) => unknown,
      ) => Promise.resolve(resolve()).then(onFulfilled, onRejected),
    };

    return builder;
  };

  const makeClient = () => ({
    from: (table: string) => makeBuilder(table),
    rpc: async (name: string, params: Row) => {
      state.rpcCalls.push({ name, params });
      if (state.rpcError) {
        return { data: null, error: state.rpcError };
      }
      return {
        data:
          state.rpcResult ?? {
            received_fund: {
              id: FUND_ID,
              barangay: params.p_barangay,
              received_date: params.p_received_date,
              source: params.p_source,
              amount_centavos: params.p_amount_centavos,
              project_id: params.p_project_id,
              abyip_ppa_id: params.p_abyip_ppa_id,
              recorded_by: params.p_recorded_by,
              recorded_at: "2026-12-16T08:00:00.000Z",
            },
            document: {
              id: DOC_ID,
              received_fund_id: FUND_ID,
              document_kind: "funds_received_support",
              file_name: params.p_file_name,
              mime_type: params.p_mime_type,
              size_bytes: params.p_size_bytes,
              sha256: params.p_sha256,
            },
          },
        error: null,
      };
    },
    storage: {
      getBucket: async () => ({
        data: state.bucketExists ? { name: "receipts" } : null,
        error: null,
      }),
      createBucket: async () => ({ error: null }),
      from: (bucket: string) => ({
        upload: async (
          path: string,
          bytes: Uint8Array,
          options: { contentType?: unknown },
        ) => {
          state.uploads.push({
            bucket,
            path,
            bytes: bytes.byteLength,
            contentType: options.contentType,
          });
          return { data: { path }, error: state.uploadError };
        },
        remove: async (paths: string[]) => {
          state.removals.push(...paths);
          return { data: [], error: state.removeError };
        },
      }),
    },
  });

  return { createClient: () => makeClient() };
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

import { GET, POST } from "@/app/api/received-funds/route";

function receiptFile(
  contents: BlobPart[] = ["official receipt bytes"],
  name = "receipt.pdf",
  type = "application/pdf",
) {
  return new File(contents, name, { type });
}

function entryForm(
  overrides: Record<string, string> = {},
  file: File | null = receiptFile(),
) {
  const form = new FormData();
  const fields: Record<string, string> = {
    received_date: "2020-01-15",
    source: "Barangay council fund release",
    amount: "25000.50",
    project_id: "7",
    abyip_ppa_id: PPA_ID,
    ...overrides,
  };
  for (const [key, value] of Object.entries(fields)) {
    form.append(key, value);
  }
  if (file) form.append("file", file);
  return form;
}

async function callPost(form: FormData) {
  const response = await POST(
    new NextRequest("http://localhost/api/received-funds", {
      method: "POST",
      body: form,
    }),
  );
  return { status: response.status, body: await response.json() };
}

async function callGet() {
  const response = await GET();
  return { status: response.status, body: await response.json() };
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");

  state.currentUser = { id: "treasurer-1" };
  state.authError = null;
  state.profile = {
    id: "treasurer-1",
    role_type: "SK_Treasurer",
    approval_status: "approved",
    barangay: "Adia",
    full_name: "Ana Reyes",
    username: "ana",
  };
  state.profileError = null;
  state.projects = [
    {
      id: 7,
      name: "Youth Learning Camp",
      fiscal_year: 2025,
      barangay: "Adia, Agoncillo",
      location: "Adia, Agoncillo",
      abyip_ppa_id: PPA_ID,
    },
    {
      id: 9,
      name: "Other Barangay Project",
      fiscal_year: 2025,
      barangay: "Bagong Sikat, Agoncillo",
      location: "Bagong Sikat, Agoncillo",
      abyip_ppa_id: OTHER_PPA_ID,
    },
  ];
  state.ppas = [
    {
      id: PPA_ID,
      reference_code: "R-001",
      title: "Youth Learning Camp",
      budget_year: 2025,
      barangay: "Adia, Agoncillo",
    },
    {
      id: OTHER_PPA_ID,
      reference_code: "R-002",
      title: "Other PPA",
      budget_year: 2025,
      barangay: "Bagong Sikat, Agoncillo",
    },
  ];
  state.receivedFunds = [];
  state.documents = [];
  state.dbErrors = {};
  state.uploadError = null;
  state.removeError = null;
  state.rpcError = null;
  state.rpcResult = null;
  state.uploads = [];
  state.removals = [];
  state.rpcCalls = [];
  state.bucketExists = true;
});

describe("POST /api/received-funds saves", () => {
  it("saves an approved Treasurer entry with the server context and private file", async () => {
    const form = entryForm({
      barangay: "Bagong Sikat, Agoncillo",
      recorded_by: "other-user",
    });

    const { status, body } = await callPost(form);

    expect(status).toBe(201);
    expect(body.data).toMatchObject({
      id: FUND_ID,
      barangay: "Adia, Agoncillo",
      received_date: "2020-01-15",
      source: "Barangay council fund release",
      amount_centavos: 2500050,
      project_id: 7,
      abyip_ppa_id: PPA_ID,
      recorded_by: "treasurer-1",
    });
    expect(body.data.documents).toHaveLength(1);
    expect(body.data.documents[0]).toMatchObject({
      id: DOC_ID,
      received_fund_id: FUND_ID,
      document_kind: "funds_received_support",
      file_name: "receipt.pdf",
    });

    expect(state.uploads).toHaveLength(1);
    expect(state.uploads[0]).toMatchObject({
      bucket: "receipts",
      contentType: "application/pdf",
      bytes: 22,
    });
    expect(state.uploads[0].path).toMatch(
      /^treasurer-1\/[0-9a-f-]+-receipt\.pdf$/,
    );

    expect(state.rpcCalls).toHaveLength(1);
    expect(state.rpcCalls[0].name).toBe("record_received_fund");
    expect(state.rpcCalls[0].params).toMatchObject({
      p_barangay: "Adia, Agoncillo",
      p_received_date: "2020-01-15",
      p_source: "Barangay council fund release",
      p_amount_centavos: 2500050,
      p_project_id: 7,
      p_abyip_ppa_id: PPA_ID,
      p_recorded_by: "treasurer-1",
      p_file_name: "receipt.pdf",
      p_mime_type: "application/pdf",
      p_size_bytes: 22,
      p_storage_path: state.uploads[0].path,
    });
    expect(state.rpcCalls[0].params.p_sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(state.removals).toHaveLength(0);
  });

  it("allows saving without optional project or plan links", async () => {
    const { status } = await callPost(
      entryForm({ project_id: "", abyip_ppa_id: "" }),
    );

    expect(status).toBe(201);
    expect(state.rpcCalls[0].params).toMatchObject({
      p_project_id: null,
      p_abyip_ppa_id: null,
    });
  });
});

describe("POST /api/received-funds validation", () => {
  it.each([
    ["missing date", { received_date: "" }, "received date"],
    ["future date", { received_date: "2999-01-01" }, "future"],
    ["empty source", { source: "   " }, "source"],
    ["zero amount", { amount: "0" }, "greater than zero"],
    ["negative amount", { amount: "-100" }, "digits only"],
    ["non-numeric amount", { amount: "abc" }, "digits only"],
    ["too many decimals", { amount: "10.123" }, "two decimal"],
    ["invalid project", { project_id: "abc" }, "project reference"],
    ["invalid plan", { abyip_ppa_id: "not-a-uuid" }, "plan reference"],
  ])("rejects %s without uploading", async (_label, overrides, message) => {
    const { status, body } = await callPost(entryForm(overrides));

    expect(status).toBe(400);
    expect(body.error.toLowerCase()).toContain(message);
    expect(state.uploads).toHaveLength(0);
    expect(state.rpcCalls).toHaveLength(0);
  });

  it("rejects a missing supporting document", async () => {
    const { status, body } = await callPost(entryForm({}, null));

    expect(status).toBe(400);
    expect(body.error).toContain("supporting document is required");
    expect(state.uploads).toHaveLength(0);
  });

  it("rejects an unsupported supporting document type", async () => {
    const { status, body } = await callPost(
      entryForm({}, receiptFile(["hello"], "notes.txt", "text/plain")),
    );

    expect(status).toBe(400);
    expect(body.error).toContain("PDF, JPEG, PNG, or WebP");
    expect(state.uploads).toHaveLength(0);
  });

  it("rejects a non-multipart body", async () => {
    const response = await POST(
      new NextRequest("http://localhost/api/received-funds", {
        method: "POST",
        body: JSON.stringify({ source: "test" }),
        headers: { "Content-Type": "application/json" },
      }),
    );

    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain("multipart form data");
  });
});

describe("POST /api/received-funds authorization", () => {
  it("requires a session", async () => {
    state.currentUser = null;
    const { status } = await callPost(entryForm());
    expect(status).toBe(401);
    expect(state.uploads).toHaveLength(0);
  });

  it.each([
    ["SK_Chairperson", "approved"],
    ["Admin", "approved"],
    ["COA", "approved"],
    ["SK_Federation", "approved"],
    ["SK_Treasurer", "pending"],
  ])("rejects role %s with approval %s", async (role, approval) => {
    state.profile = {
      ...state.profile,
      role_type: role,
      approval_status: approval,
    };

    const { status, body } = await callPost(entryForm());

    expect(status).toBe(403);
    expect(body.error).toContain("Only an approved SK Treasurer");
    expect(state.uploads).toHaveLength(0);
  });

  it("rejects a Treasurer with an ambiguous barangay", async () => {
    state.profile = { ...state.profile, barangay: "San Jose" };

    const { status, body } = await callPost(entryForm());

    expect(status).toBe(403);
    expect(body.error).toContain("canonical barangay");
    expect(state.uploads).toHaveLength(0);
  });

  it("returns 500 when configuration is missing", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const { status, body } = await callPost(entryForm());
    expect(status).toBe(500);
    expect(body.error).toBe("Server configuration error.");
  });
});

describe("POST /api/received-funds cross-barangay links", () => {
  it("rejects a project from another barangay", async () => {
    const { status, body } = await callPost(
      entryForm({ project_id: "9", abyip_ppa_id: "" }),
    );

    expect(status).toBe(403);
    expect(body.error).toContain("own barangay");
    expect(state.uploads).toHaveLength(0);
    expect(state.rpcCalls).toHaveLength(0);
  });

  it("rejects an ABYIP PPA from another barangay", async () => {
    const { status, body } = await callPost(
      entryForm({ project_id: "", abyip_ppa_id: OTHER_PPA_ID }),
    );

    expect(status).toBe(403);
    expect(body.error).toContain("own barangay");
    expect(state.uploads).toHaveLength(0);
  });

  it("rejects a project and PPA that conflict with the project's plan link", async () => {
    state.projects[0] = {
      ...state.projects[0],
      abyip_ppa_id: OTHER_PPA_ID,
    };

    const { status, body } = await callPost(entryForm());

    expect(status).toBe(400);
    expect(body.error).toContain("does not match the project's plan link");
    expect(state.uploads).toHaveLength(0);
  });

  it("rejects a project that does not exist", async () => {
    const { status, body } = await callPost(
      entryForm({ project_id: "999", abyip_ppa_id: "" }),
    );

    expect(status).toBe(400);
    expect(body.error).toBe("The selected project was not found.");
    expect(state.uploads).toHaveLength(0);
  });
});

describe("POST /api/received-funds failure cleanup", () => {
  it("does not call the database when the storage upload fails", async () => {
    state.uploadError = { message: "storage offline" };

    const { status, body } = await callPost(entryForm());

    expect(status).toBe(500);
    expect(body.error).toContain("Failed to upload the supporting document");
    expect(state.rpcCalls).toHaveLength(0);
    expect(state.removals).toHaveLength(0);
  });

  it("removes the uploaded object when the database save fails", async () => {
    state.rpcError = { code: "XX000", message: "database offline" };

    const { status, body } = await callPost(entryForm());

    expect(status).toBe(500);
    expect(body.error).toBe("Failed to save the received-fund record.");
    expect(body.cleanup).toBe("completed");
    expect(state.removals).toEqual([state.uploads[0].path]);
  });

  it("maps trigger errors and still cleans up the uploaded object", async () => {
    state.rpcError = {
      code: "P0001",
      message: "RECEIVED_FUND_PROJECT_BARANGAY_MISMATCH",
    };

    const { status, body } = await callPost(entryForm());

    expect(status).toBe(403);
    expect(body.error).toContain("own barangay");
    expect(body.cleanup).toBe("completed");
    expect(state.removals).toEqual([state.uploads[0].path]);
  });

  it("reports an explicit cleanup failure instead of a success shape", async () => {
    state.rpcError = { code: "XX000", message: "database offline" };
    state.removeError = { message: "storage denied delete" };

    const { status, body } = await callPost(entryForm());

    expect(status).toBe(500);
    expect(body.error).toContain("could not be cleaned up");
    expect(body.cleanup).toBe("failed");
    expect(state.removals).toEqual([state.uploads[0].path]);
  });
});

describe("GET /api/received-funds", () => {
  beforeEach(() => {
    state.receivedFunds = [
      {
        id: FUND_ID,
        barangay: "Adia, Agoncillo",
        received_date: "2026-01-15",
        source: "Barangay fund release",
        amount_centavos: 2500050,
        project_id: 7,
        abyip_ppa_id: PPA_ID,
        recorded_by: "treasurer-1",
        recorded_at: "2026-01-15T08:00:00.000Z",
      },
      {
        id: "66666666-6666-4666-8666-666666666666",
        barangay: "Adia, Agoncillo",
        received_date: "2026-02-01",
        source: "Donation",
        amount_centavos: 100000,
        project_id: null,
        abyip_ppa_id: null,
        recorded_by: "treasurer-1",
        recorded_at: "2026-02-01T08:00:00.000Z",
      },
      {
        id: "77777777-7777-4777-8777-777777777777",
        barangay: "Bagong Sikat, Agoncillo",
        received_date: "2026-03-01",
        source: "Other barangay",
        amount_centavos: 999999,
        project_id: null,
        abyip_ppa_id: null,
        recorded_by: "other-treasurer",
        recorded_at: "2026-03-01T08:00:00.000Z",
      },
    ];
    state.documents = [
      {
        id: DOC_ID,
        received_fund_id: FUND_ID,
        file_name: "receipt.pdf",
        mime_type: "application/pdf",
        size_bytes: 21,
        sha256: "a".repeat(64),
        created_at: "2026-01-15T08:00:00.000Z",
      },
    ];
  });

  it("returns only the Treasurer barangay entries, links, options, and saved total", async () => {
    const { status, body } = await callGet();

    expect(status).toBe(200);
    expect(body.data).toHaveLength(2);
    expect(body.data.every((row: Row) => row.barangay === "Adia, Agoncillo")).toBe(
      true,
    );
    expect(body.data[0].documents).toHaveLength(1);
    expect(body.data[0].documents[0].file_name).toBe("receipt.pdf");
    expect(body.meta).toMatchObject({
      count: 2,
      total_recorded_centavos: 2600050,
      barangay: "Adia, Agoncillo",
    });
    expect(body.options.projects).toEqual([
      expect.objectContaining({ id: 7, name: "Youth Learning Camp" }),
    ]);
    expect(body.options.abyip_ppas).toEqual([
      expect.objectContaining({ id: PPA_ID, reference_code: "R-001" }),
    ]);
  });

  it("does not return another barangay's entries to a Treasurer from that other barangay", async () => {
    state.profile = {
      ...state.profile,
      barangay: "Bagong Sikat, Agoncillo",
    };

    const { status, body } = await callGet();

    expect(status).toBe(200);
    expect(body.data.map((row: Row) => row.source)).toEqual(["Other barangay"]);
    expect(body.meta.total_recorded_centavos).toBe(999999);
  });

  it("allows an approved oversight role to read without barangay options", async () => {
    state.profile = {
      ...state.profile,
      role_type: "COA",
      barangay: null,
    };

    const { status, body } = await callGet();

    expect(status).toBe(200);
    expect(body.data).toHaveLength(3);
    expect(body.meta.total_recorded_centavos).toBe(3600049);
    expect(body.options).toBeUndefined();
  });

  it("allows an approved same-barangay Chairperson to read entries without options", async () => {
    state.profile = {
      ...state.profile,
      role_type: "SK_Chairperson",
      barangay: "Adia, Agoncillo",
    };

    const { status, body } = await callGet();

    expect(status).toBe(200);
    expect(body.data).toHaveLength(2);
    expect(body.options).toBeUndefined();
  });

  it.each([
    ["SK_Chairperson", "pending"],
    ["SK_Treasurer", "pending"],
    ["Vendor", "approved"],
    ["BMO", "approved"],
  ])("rejects unapproved or unauthorized role %s with status %s", async (role, approval) => {
    state.profile = {
      ...state.profile,
      role_type: role,
      approval_status: approval,
    };

    const { status } = await callGet();

    expect(status).toBe(403);
  });

  it("requires a session", async () => {
    state.currentUser = null;
    const { status } = await callGet();
    expect(status).toBe(401);
  });

  it("returns 500 when documents cannot be loaded", async () => {
    state.dbErrors = { documents: { code: "XX000" } };
    const { status, body } = await callGet();
    expect(status).toBe(500);
    expect(body.error).toContain("supporting documents");
  });
});
