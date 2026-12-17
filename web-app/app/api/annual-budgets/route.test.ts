import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;

const PPA_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_PPA_ID = "33333333-3333-4333-8333-333333333333";
const PPA_2025_ID = "44444444-4444-4444-8444-444444444444";
const BUDGET_ID = "55555555-5555-4555-8555-555555555555";
const DOC_ID = "66666666-6666-4666-8666-666666666666";

const state = vi.hoisted(() => ({
  currentUser: { id: "treasurer-1" } as { id: string } | null,
  authError: null as { message?: string } | null,
  profile: null as Row | null,
  profileError: null as { code?: string } | null,
  projects: [] as Row[],
  ppas: [] as Row[],
  budgets: [] as Row[],
  lineItems: [] as Row[],
  documents: [] as Row[],
  dbErrors: {} as Record<string, { code?: string; message?: string } | null>,
  uploadError: null as { message: string } | null,
  uploadFailureAt: null as number | null,
  uploadAttempts: 0,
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
    const conditions: { column: string; values: unknown[] }[] = [];

    const rowsFor = () => {
      if (table === "projects") return state.projects;
      if (table === "abyip_ppas") return state.ppas;
      if (table === "annual_budgets") return state.budgets;
      if (table === "annual_budget_line_items") return state.lineItems;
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
        conditions.every((condition) =>
          condition.values.some(
            (value) => String(row[condition.column]) === String(value),
          ),
        ),
      );

      return { data: rows, error: null };
    };

    const builder: Record<string, unknown> = {
      select: () => builder,
      eq: (column: string, value: unknown) => {
        conditions.push({ column, values: [value] });
        return builder;
      },
      in: (column: string, values: unknown[]) => {
        conditions.push({ column, values });
        return builder;
      },
      order: () => builder,
      maybeSingle: async () => {
        const result = resolve();
        if (result.error) return { data: null, error: result.error };
        if (table === "profiles") {
          return { data: result.data ?? null, error: null };
        }
        const rows = Array.isArray(result.data) ? result.data : [];
        return { data: rows[0] ?? null, error: null };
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
      if (state.rpcResult) {
        return { data: state.rpcResult, error: null };
      }

      const ppaIds = (params.p_line_ppa_ids ?? []) as (string | null)[];
      const projectIds = (params.p_line_project_ids ?? []) as (
        | number
        | null
      )[];
      const amounts = (params.p_line_amounts ?? []) as number[];
      const fileNames = (params.p_file_names ?? []) as string[];
      const mimes = (params.p_mime_types ?? []) as string[];
      const sizes = (params.p_size_bytes ?? []) as number[];
      const sha = (params.p_sha256 ?? []) as string[];

      return {
        data: {
          annual_budget: {
            id: BUDGET_ID,
            barangay: params.p_barangay,
            budget_year: params.p_budget_year,
            total_amount_centavos: params.p_total_amount_centavos,
            approval_body: params.p_approval_body,
            approval_decision: params.p_approval_decision,
            approval_date: params.p_approval_date,
            approval_notes: params.p_approval_notes,
            recorded_by: params.p_recorded_by,
            recorded_at: "2026-12-17T08:00:00.000Z",
          },
          line_items: amounts.map((amount, index) => ({
            annual_budget_id: BUDGET_ID,
            abyip_ppa_id: ppaIds[index] ?? null,
            project_id: projectIds[index] ?? null,
            amount_centavos: amount,
          })),
          documents: fileNames.map((fileName, index) => ({
            id: index === 0 ? DOC_ID : `doc-${index}`,
            annual_budget_id: BUDGET_ID,
            document_kind: "annual_budget_support",
            file_name: fileName,
            mime_type: mimes[index],
            size_bytes: sizes[index],
            sha256: sha[index],
          })),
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
          state.uploadAttempts += 1;
          const failure =
            state.uploadError ||
            (state.uploadFailureAt === state.uploadAttempts
              ? { message: "second upload failed" }
              : null);
          if (failure) {
            return { data: null, error: failure };
          }
          state.uploads.push({
            bucket,
            path,
            bytes: bytes.byteLength,
            contentType: options.contentType,
          });
          return { data: { path }, error: null };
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

import { GET, POST } from "@/app/api/annual-budgets/route";

function docFile(
  contents: BlobPart[] = ["annual budget bytes"],
  name = "annual-budget.pdf",
  type = "application/pdf",
) {
  return new File(contents, name, { type });
}

function budgetForm(options: {
  overrides?: Record<string, string>;
  lineItems?: unknown;
  files?: File[];
} = {}) {
  const form = new FormData();
  const fields: Record<string, string> = {
    budget_year: "2026",
    total_amount: "1,250,000.50",
    approval_body: "Sangguniang Bayan",
    approval_decision: "Recorded as approved by the user",
    approval_date: "2026-12-01",
    approval_notes: "Resolution copy attached.",
    line_items: JSON.stringify([
      { abyip_ppa_id: PPA_ID, project_id: "7", amount: "50000.25" },
      { abyip_ppa_id: null, project_id: "7", amount: "1000" },
    ]),
    ...options.overrides,
  };
  if (options.lineItems !== undefined) {
    fields.line_items =
      typeof options.lineItems === "string"
        ? options.lineItems
        : JSON.stringify(options.lineItems);
  }
  for (const [key, value] of Object.entries(fields)) {
    form.append(key, value);
  }
  const files = options.files ?? [docFile()];
  for (const file of files) form.append("files", file);
  return form;
}

async function callPost(form: FormData) {
  const response = await POST(
    new NextRequest("http://localhost/api/annual-budgets", {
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
      fiscal_year: 2026,
      barangay: "Adia, Agoncillo",
      location: "Adia, Agoncillo",
      abyip_ppa_id: PPA_ID,
    },
    {
      id: 9,
      name: "Other Barangay Project",
      fiscal_year: 2026,
      barangay: "Bagong Sikat, Agoncillo",
      location: "Bagong Sikat, Agoncillo",
      abyip_ppa_id: OTHER_PPA_ID,
    },
    {
      id: 10,
      name: "Old Year Project",
      fiscal_year: 2025,
      barangay: "Adia, Agoncillo",
      location: "Adia, Agoncillo",
      abyip_ppa_id: PPA_2025_ID,
    },
    {
      id: 11,
      name: "Different Plan Project",
      fiscal_year: 2026,
      barangay: "Adia, Agoncillo",
      location: "Adia, Agoncillo",
      abyip_ppa_id: OTHER_PPA_ID,
    },
  ];
  state.ppas = [
    {
      id: PPA_ID,
      reference_code: "R-001",
      title: "Youth Learning Camp",
      budget_year: 2026,
      barangay: "Adia, Agoncillo",
    },
    {
      id: OTHER_PPA_ID,
      reference_code: "R-002",
      title: "Other PPA",
      budget_year: 2026,
      barangay: "Bagong Sikat, Agoncillo",
    },
    {
      id: PPA_2025_ID,
      reference_code: "R-003",
      title: "Old PPA",
      budget_year: 2025,
      barangay: "Adia, Agoncillo",
    },
  ];
  state.budgets = [];
  state.lineItems = [];
  state.documents = [];
  state.dbErrors = {};
  state.uploadError = null;
  state.uploadFailureAt = null;
  state.uploadAttempts = 0;
  state.removeError = null;
  state.rpcError = null;
  state.rpcResult = null;
  state.uploads = [];
  state.removals = [];
  state.rpcCalls = [];
  state.bucketExists = true;
});

describe("POST /api/annual-budgets saves", () => {
  it("saves an approved Treasurer Annual Budget with server context, line items, and private files", async () => {
    const form = budgetForm({
      overrides: {
        barangay: "Bagong Sikat, Agoncillo",
        recorded_by: "other-user",
      },
      files: [
        docFile(["annual budget"], "annual-budget.pdf", "application/pdf"),
        docFile(["approval evidence"], "approval.png", "image/png"),
      ],
    });

    const { status, body } = await callPost(form);

    expect(status).toBe(201);
    expect(body.data).toMatchObject({
      id: BUDGET_ID,
      barangay: "Adia, Agoncillo",
      budget_year: 2026,
      total_amount_centavos: 125000050,
      recorded_by: "treasurer-1",
    });
    expect(body.data.line_items).toHaveLength(2);
    expect(body.data.line_items[0]).toMatchObject({
      abyip_ppa_id: PPA_ID,
      project_id: 7,
      amount_centavos: 5000025,
    });
    expect(body.data.documents).toHaveLength(2);
    expect(body.data.documents[0]).toMatchObject({
      annual_budget_id: BUDGET_ID,
      document_kind: "annual_budget_support",
      file_name: "annual-budget.pdf",
    });

    expect(state.uploads).toHaveLength(2);
    expect(state.uploads[0]).toMatchObject({
      bucket: "receipts",
      contentType: "application/pdf",
    });
    expect(state.uploads[0].path).toMatch(
      /^treasurer-1\/[0-9a-f-]+-annual-budget\.pdf$/,
    );
    expect(state.uploads[1]).toMatchObject({ contentType: "image/png" });

    expect(state.rpcCalls).toHaveLength(1);
    expect(state.rpcCalls[0].name).toBe("record_annual_budget");
    expect(state.rpcCalls[0].params).toMatchObject({
      p_barangay: "Adia, Agoncillo",
      p_budget_year: 2026,
      p_total_amount_centavos: 125000050,
      p_approval_body: "Sangguniang Bayan",
      p_approval_decision: "Recorded as approved by the user",
      p_approval_date: "2026-12-01",
      p_approval_notes: "Resolution copy attached.",
      p_recorded_by: "treasurer-1",
      p_line_project_ids: [7, 7],
      p_line_amounts: [5000025, 100000],
    });
    expect(state.rpcCalls[0].params.p_line_ppa_ids).toEqual([PPA_ID, null]);
    expect(state.rpcCalls[0].params.p_sha256).toEqual([
      expect.stringMatching(/^[a-f0-9]{64}$/),
      expect.stringMatching(/^[a-f0-9]{64}$/),
    ]);
    expect(state.removals).toHaveLength(0);
  });

  it("saves without optional approval details", async () => {
    const { status } = await callPost(
      budgetForm({
        overrides: {
          approval_body: "",
          approval_decision: "",
          approval_date: "",
          approval_notes: "",
        },
        lineItems: [{ abyip_ppa_id: PPA_ID, amount: "1000" }],
      }),
    );

    expect(status).toBe(201);
    expect(state.rpcCalls[0].params).toMatchObject({
      p_approval_body: null,
      p_approval_decision: null,
      p_approval_date: null,
      p_approval_notes: null,
    });
  });
});

describe("POST /api/annual-budgets validation", () => {
  it.each([
    ["missing year", { budget_year: "" }, "whole year"],
    ["year out of range", { budget_year: "2101" }, "whole year"],
    ["zero total", { total_amount: "0" }, "greater than zero"],
    ["negative total", { total_amount: "-10" }, "digits only"],
    ["future approval date", { approval_date: "2999-01-01" }, "future"],
    ["bad approval date", { approval_date: "2026-02-30" }, "real calendar date"],
    ["non-JSON line items", { line_items: "not-json" }, "json list"],
  ])("rejects %s without uploading", async (_label, override, message) => {
    const { status, body } = await callPost(
      budgetForm({ overrides: override as Record<string, string> }),
    );

    expect(status).toBe(400);
    expect(body.error.toLowerCase()).toContain(message);
    expect(state.uploads).toHaveLength(0);
    expect(state.rpcCalls).toHaveLength(0);
  });

  it("rejects missing supporting documents", async () => {
    const { status, body } = await callPost(
      budgetForm({ files: [] }),
    );

    expect(status).toBe(400);
    expect(body.error).toContain("at least one");
    expect(state.uploads).toHaveLength(0);
  });

  it("rejects too many supporting documents", async () => {
    const files = Array.from({ length: 6 }, (_, index) =>
      docFile([`file ${index}`], `file-${index}.pdf`),
    );
    const { status, body } = await callPost(budgetForm({ files }));

    expect(status).toBe(400);
    expect(body.error).toContain("up to 5");
    expect(state.uploads).toHaveLength(0);
  });

  it("rejects an unsupported supporting document type", async () => {
    const { status, body } = await callPost(
      budgetForm({
        files: [docFile(["hello"], "notes.txt", "text/plain")],
      }),
    );

    expect(status).toBe(400);
    expect(body.error).toContain("PDF, JPEG, PNG, or WebP");
    expect(state.uploads).toHaveLength(0);
  });

  it("rejects a non-multipart body", async () => {
    const response = await POST(
      new NextRequest("http://localhost/api/annual-budgets", {
        method: "POST",
        body: JSON.stringify({ budget_year: 2026 }),
        headers: { "Content-Type": "application/json" },
      }),
    );

    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain("multipart form data");
  });
});

describe("POST /api/annual-budgets authorization", () => {
  it("requires a session", async () => {
    state.currentUser = null;
    const { status } = await callPost(budgetForm());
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

    const { status, body } = await callPost(budgetForm());

    expect(status).toBe(403);
    expect(body.error).toMatch(
      /Only an approved SK Treasurer|approved profile is required/i,
    );
    expect(state.uploads).toHaveLength(0);
  });

  it("rejects a Treasurer with an ambiguous barangay", async () => {
    state.profile = { ...state.profile, barangay: "San Jose" };

    const { status, body } = await callPost(budgetForm());

    expect(status).toBe(403);
    expect(body.error).toContain("canonical barangay");
    expect(state.uploads).toHaveLength(0);
  });

  it("returns 500 when configuration is missing", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const { status, body } = await callPost(budgetForm());
    expect(status).toBe(500);
    expect(body.error).toBe("Server configuration error.");
  });
});

describe("POST /api/annual-budgets link validation", () => {
  it.each([
    [
      "project from another barangay",
      [{ project_id: "9", amount: "100" }],
      "own barangay",
      403,
    ],
    [
      "ABYIP PPA from another barangay",
      [{ abyip_ppa_id: OTHER_PPA_ID, amount: "100" }],
      "own barangay",
      403,
    ],
    [
      "project from a different year",
      [{ project_id: "10", amount: "100" }],
      "match the Annual Budget year",
      400,
    ],
    [
      "ABYIP PPA from a different year",
      [{ abyip_ppa_id: PPA_2025_ID, amount: "100" }],
      "match the Annual Budget year",
      400,
    ],
    [
      "project and PPA that conflict with the project's plan link",
      [{ abyip_ppa_id: PPA_ID, project_id: "11", amount: "100" }],
      "does not match the project's plan link",
      400,
    ],
    [
      "missing project",
      [{ project_id: "999", amount: "100" }],
      "project was not found",
      400,
    ],
    [
      "missing PPA",
      [
        {
          abyip_ppa_id: "77777777-7777-4777-8777-777777777777",
          amount: "100",
        },
      ],
      "ABYIP PPA was not found",
      400,
    ],
    [
      "line item without a link",
      [{ amount: "100" }],
      "must link to an ABYIP PPA or a project",
      400,
    ],
  ])("rejects %s before uploading", async (_label, lineItems, message, status) => {
    const { status: actualStatus, body } = await callPost(
      budgetForm({ lineItems }),
    );

    expect(actualStatus).toBe(status);
    expect(body.error.toLowerCase()).toContain(message.toLowerCase());
    expect(state.uploads).toHaveLength(0);
    expect(state.rpcCalls).toHaveLength(0);
  });
});

describe("POST /api/annual-budgets failure cleanup", () => {
  it("does not call the database when the first upload fails", async () => {
    state.uploadError = { message: "storage offline" };

    const { status, body } = await callPost(budgetForm());

    expect(status).toBe(500);
    expect(body.error).toContain("Failed to upload a supporting document");
    expect(state.rpcCalls).toHaveLength(0);
    expect(state.removals).toHaveLength(0);
  });

  it("removes earlier uploads when a later upload fails", async () => {
    state.uploadFailureAt = 2;

    const { status, body } = await callPost(
      budgetForm({
        files: [
          docFile(["one"], "one.pdf"),
          docFile(["two"], "two.pdf"),
        ],
      }),
    );

    expect(status).toBe(500);
    expect(body.cleanup).toBe("completed");
    expect(state.uploads).toHaveLength(1);
    expect(state.removals).toEqual([state.uploads[0].path]);
    expect(state.rpcCalls).toHaveLength(0);
  });

  it("reports an upload cleanup failure explicitly", async () => {
    state.uploadFailureAt = 2;
    state.removeError = { message: "storage denied delete" };

    const { status, body } = await callPost(
      budgetForm({
        files: [
          docFile(["one"], "one.pdf"),
          docFile(["two"], "two.pdf"),
        ],
      }),
    );

    expect(status).toBe(500);
    expect(body.cleanup).toBe("failed");
    expect(body.error).toContain("could not be cleaned up");
  });

  it("removes all uploaded files when the database save fails", async () => {
    state.rpcError = { code: "XX000", message: "database offline" };

    const { status, body } = await callPost(budgetForm());

    expect(status).toBe(500);
    expect(body.error).toBe("Failed to save the Annual Budget.");
    expect(body.cleanup).toBe("completed");
    expect(state.removals).toEqual([state.uploads[0].path]);
  });

  it("maps trigger errors and still cleans up uploaded files", async () => {
    state.rpcError = {
      code: "P0001",
      message: "ANNUAL_BUDGET_PPA_BARANGAY_MISMATCH",
    };

    const { status, body } = await callPost(budgetForm());

    expect(status).toBe(403);
    expect(body.error).toContain("own barangay");
    expect(body.cleanup).toBe("completed");
    expect(state.removals).toEqual([state.uploads[0].path]);
  });

  it("maps duplicate budget year to 409 and cleans up", async () => {
    state.rpcError = {
      code: "P0001",
      message: "ANNUAL_BUDGET_DUPLICATE_YEAR",
    };

    const { status, body } = await callPost(budgetForm());

    expect(status).toBe(409);
    expect(body.error).toContain("already exists");
    expect(body.cleanup).toBe("completed");
  });

  it("reports an explicit cleanup failure after a database save failure", async () => {
    state.rpcError = { code: "XX000", message: "database offline" };
    state.removeError = { message: "storage denied delete" };

    const { status, body } = await callPost(budgetForm());

    expect(status).toBe(500);
    expect(body.error).toContain("could not be cleaned up");
    expect(body.cleanup).toBe("failed");
    expect(state.removals).toEqual([state.uploads[0].path]);
  });
});

describe("GET /api/annual-budgets", () => {
  beforeEach(() => {
    state.budgets = [
      {
        id: BUDGET_ID,
        barangay: "Adia, Agoncillo",
        budget_year: 2026,
        total_amount_centavos: 125000050,
        approval_body: "Sangguniang Bayan",
        approval_decision: "Recorded as approved by the user",
        approval_date: "2026-12-01",
        approval_notes: "Resolution copy attached.",
        recorded_by: "treasurer-1",
        recorded_at: "2026-12-17T08:00:00.000Z",
      },
      {
        id: "88888888-8888-4888-8888-888888888888",
        barangay: "Bagong Sikat, Agoncillo",
        budget_year: 2026,
        total_amount_centavos: 500000,
        approval_body: null,
        approval_decision: null,
        approval_date: null,
        approval_notes: null,
        recorded_by: "other-treasurer",
        recorded_at: "2026-12-16T08:00:00.000Z",
      },
    ];
    state.lineItems = [
      {
        id: "line-1",
        annual_budget_id: BUDGET_ID,
        abyip_ppa_id: PPA_ID,
        project_id: 7,
        amount_centavos: 5000025,
        created_at: "2026-12-17T08:00:00.000Z",
      },
      {
        id: "line-2",
        annual_budget_id: "88888888-8888-4888-8888-888888888888",
        abyip_ppa_id: OTHER_PPA_ID,
        project_id: 9,
        amount_centavos: 500000,
        created_at: "2026-12-16T08:00:00.000Z",
      },
    ];
    state.documents = [
      {
        id: DOC_ID,
        annual_budget_id: BUDGET_ID,
        document_kind: "annual_budget_support",
        file_name: "annual-budget.pdf",
        mime_type: "application/pdf",
        size_bytes: 21,
        sha256: "a".repeat(64),
        created_at: "2026-12-17T08:00:00.000Z",
      },
    ];
  });

  it("returns only the Treasurer barangay budgets, labels, documents, and options", async () => {
    const { status, body } = await callGet();

    expect(status).toBe(200);
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({
      id: BUDGET_ID,
      barangay: "Adia, Agoncillo",
      budget_year: 2026,
      total_amount_centavos: 125000050,
    });
    expect(body.data[0].line_items).toHaveLength(1);
    expect(body.data[0].line_items[0]).toMatchObject({
      project_name: "Youth Learning Camp",
      abyip_ppa_reference_code: "R-001",
      abyip_ppa_title: "Youth Learning Camp",
    });
    expect(body.data[0].documents).toHaveLength(1);
    expect(body.data[0].documents[0].file_name).toBe("annual-budget.pdf");
    expect(body.meta).toMatchObject({
      count: 1,
      barangay: "Adia, Agoncillo",
    });
    expect(body.options.projects).toEqual([
      expect.objectContaining({ id: 7, name: "Youth Learning Camp" }),
      expect.objectContaining({ id: 10, name: "Old Year Project" }),
      expect.objectContaining({ id: 11, name: "Different Plan Project" }),
    ]);
    expect(body.options.abyip_ppas).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: PPA_ID, reference_code: "R-001" }),
        expect.objectContaining({ id: PPA_2025_ID, reference_code: "R-003" }),
      ]),
    );
  });

  it("does not return another barangay's budgets to a Treasurer from that barangay", async () => {
    state.profile = {
      ...state.profile,
      barangay: "Bagong Sikat, Agoncillo",
    };

    const { status, body } = await callGet();

    expect(status).toBe(200);
    expect(body.data.map((row: Row) => row.id)).toEqual([
      "88888888-8888-4888-8888-888888888888",
    ]);
  });

  it("allows an approved oversight role to read all budgets without options", async () => {
    state.profile = {
      ...state.profile,
      role_type: "COA",
      barangay: null,
    };

    const { status, body } = await callGet();

    expect(status).toBe(200);
    expect(body.data).toHaveLength(2);
    expect(body.options).toBeUndefined();
  });

  it("allows an approved same-barangay Chairperson to read budgets without options", async () => {
    state.profile = {
      ...state.profile,
      role_type: "SK_Chairperson",
      barangay: "Adia, Agoncillo",
    };

    const { status, body } = await callGet();

    expect(status).toBe(200);
    expect(body.data).toHaveLength(1);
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

  it("returns 500 when line items cannot be loaded", async () => {
    state.dbErrors = { annual_budget_line_items: { code: "XX000" } };
    const { status, body } = await callGet();
    expect(status).toBe(500);
    expect(body.error).toContain("line items");
  });
});
