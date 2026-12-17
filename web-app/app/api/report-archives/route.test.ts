import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const ARCHIVE_ID = "11111111-1111-4111-8111-111111111111";
const DOCUMENT_ID = "22222222-2222-4222-8222-222222222222";
const EXPENSE_ID = "33333333-3333-4333-8333-333333333333";

const mocks = vi.hoisted(() => ({
  currentUser: null as { id: string } | null,
  authError: null as { status?: number } | null,
  profile: null as Record<string, unknown> | null,
  profileError: null as { code?: string } | null,
  sourceRecords: {
    allocations: [] as Record<string, unknown>[],
    expenses: [] as Record<string, unknown>[],
    awards: [] as Record<string, unknown>[],
  },
  sourceErrorTable: null as string | null,
  expenseById: {} as Record<string, Record<string, unknown> | null>,
  projectById: {} as Record<string, Record<string, unknown> | null>,
  archives: [] as Record<string, unknown>[],
  archivesError: null as { code?: string } | null,
  archiveQueries: [] as Record<string, unknown>[],
  documents: [] as Record<string, unknown>[],
  documentsError: null as { code?: string } | null,
  links: [] as Record<string, unknown>[],
  linksError: null as { code?: string } | null,
  uploads: [] as {
    bucket: string;
    path: string;
    bytes: number;
    contentType: unknown;
    upsert: unknown;
  }[],
  uploadError: null as { message: string } | null,
  removals: [] as string[],
  removeError: null as { message: string } | null,
  rpcCalls: [] as { name: string; params: Record<string, unknown> }[],
  rpcError: null as { code?: string; message?: string } | null,
  rpcResult: null as Record<string, unknown> | null,
  bucketExists: true,
  bucketError: null as { message: string } | null,
}));

vi.mock("@supabase/supabase-js", () => {
  const profilesBuilder = {
    select: () => profilesBuilder,
    eq: () => profilesBuilder,
    maybeSingle: async () => ({
      data: mocks.profile,
      error: mocks.profileError,
    }),
  };

  const makeSourceBuilder = (table: "expenses" | "projects") => {
    let single = false;
    const filters: Record<string, unknown> = {};
    const builder: Record<string, unknown> = {
      select: () => builder,
      eq: (column: string, value: unknown) => {
        filters[column] = value;
        return builder;
      },
      gte: (column: string, value: unknown) => {
        filters[column] = value;
        return builder;
      },
      lte: (column: string, value: unknown) => {
        filters[column] = value;
        return builder;
      },
      order: () => builder,
      limit: () => builder,
      maybeSingle: async () => {
        single = true;
        const id = String(filters.id ?? "");
        const data =
          table === "expenses"
            ? mocks.expenseById[id] ?? null
            : mocks.projectById[id] ?? null;
        return { data, error: null };
      },
      then: (
        onFulfilled: (value: unknown) => unknown,
        onRejected?: (reason: unknown) => unknown,
      ) => {
        if (single) {
          return Promise.resolve({ data: null, error: null }).then(
            onFulfilled,
            onRejected,
          );
        }
        if (mocks.sourceErrorTable === table) {
          return Promise.resolve({
            data: null,
            error: { code: "XX000" },
          }).then(onFulfilled, onRejected);
        }
        return Promise.resolve({
          data: table === "projects" ? [] : mocks.sourceRecords[table],
          error: null,
        }).then(onFulfilled, onRejected);
      },
    };
    return builder;
  };

  const makeListBuilder = (
    resolve: () => { data: unknown; error: unknown },
    track?: (filters: Record<string, unknown>) => void,
  ) => {
    const filters: Record<string, unknown> = {};
    const builder: Record<string, unknown> = {
      select: () => builder,
      order: () => builder,
      limit: () => builder,
      in: () => builder,
      eq: (column: string, value: unknown) => {
        filters[column] = value;
        return builder;
      },
      gte: (column: string, value: unknown) => {
        filters[column] = value;
        return builder;
      },
      lte: (column: string, value: unknown) => {
        filters[column] = value;
        return builder;
      },
      then: (
        onFulfilled: (value: unknown) => unknown,
        onRejected?: (reason: unknown) => unknown,
      ) => {
        track?.(filters);
        return Promise.resolve(resolve()).then(onFulfilled, onRejected);
      },
    };
    return builder;
  };

  const makeClient = () => ({
    from: (table: string) => {
      if (table === "profiles") return profilesBuilder;
      if (table === "expenses" || table === "projects") {
        return makeSourceBuilder(table);
      }
      if (table === "report_archives") {
        return makeListBuilder(
          () => ({ data: mocks.archives, error: mocks.archivesError }),
          (filters) => mocks.archiveQueries.push(filters),
        );
      }
      if (table === "documents") {
        return makeListBuilder(() => ({
          data: mocks.documents,
          error: mocks.documentsError,
        }));
      }
      if (table === "report_archive_links") {
        return makeListBuilder(() => ({
          data: mocks.links,
          error: mocks.linksError,
        }));
      }
      return makeListBuilder(
        () => ({ data: mocks.sourceRecords.allocations, error: null }),
      );
    },
    rpc: async (name: string, params: Record<string, unknown>) => {
      mocks.rpcCalls.push({ name, params });
      if (mocks.rpcError) {
        return { data: null, error: mocks.rpcError };
      }
      if (mocks.rpcResult) {
        return { data: mocks.rpcResult, error: null };
      }
      return {
        data: {
          archive: {
            id: ARCHIVE_ID,
            document_id: DOCUMENT_ID,
            report_kind: params.p_report_kind,
            period_start: params.p_period_start,
            period_end: params.p_period_end,
            include_receipts: params.p_include_receipts,
            barangay: "Adia, Agoncillo",
            uploaded_by: params.p_uploaded_by,
            recorded_at: "2026-12-17T02:00:00.000Z",
          },
          document: {
            id: DOCUMENT_ID,
            file_name: params.p_file_name,
            mime_type: params.p_mime_type,
            size_bytes: params.p_size_bytes,
            sha256: params.p_sha256,
            created_at: "2026-12-17T02:00:00.000Z",
          },
          links: [],
        },
        error: null,
      };
    },
    storage: {
      getBucket: async () => {
        if (mocks.bucketError) throw new Error(mocks.bucketError.message);
        return {
          data: mocks.bucketExists ? { name: "receipts" } : null,
          error: null,
        };
      },
      createBucket: async () => ({ error: null }),
      from: (bucket: string) => ({
        upload: async (
          path: string,
          bytes: Uint8Array,
          options: { contentType?: unknown; upsert?: unknown },
        ) => {
          mocks.uploads.push({
            bucket,
            path,
            bytes: bytes.byteLength,
            contentType: options.contentType,
            upsert: options.upsert,
          });
          if (mocks.uploadError) {
            return { data: null, error: mocks.uploadError };
          }
          return { data: { path }, error: null };
        },
        remove: async (paths: string[]) => {
          mocks.removals.push(...paths);
          return { data: [], error: mocks.removeError };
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
        data: { user: mocks.currentUser },
        error: mocks.authError,
      }),
    },
  }),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [], set: () => {} }),
}));

import { GET, POST } from "@/app/api/report-archives/route";
import { buildReportPdf } from "@/lib/reportPdf";
import { buildFinancialSummaryReport, type ReportMeta } from "@/lib/reports";

function pdfFile(
  contents: BlobPart[] = ["%PDF-1.4 synthetic generated report"],
  name = "liquidation-report_adia_2026-01-01_2026-01-31.pdf",
  type = "application/pdf",
) {
  return new File(contents, name, { type });
}

function archiveForm(
  overrides: Record<string, string | string[]> = {},
  files: File[] = [pdfFile()],
) {
  const form = new FormData();
  const fields: Record<string, string | string[]> = {
    report_kind: "liquidation",
    period_start: "2026-01-01",
    period_end: "2026-01-31",
    include_receipts: "true",
    ...overrides,
  };
  for (const [key, value] of Object.entries(fields)) {
    const values = Array.isArray(value) ? value : [value];
    for (const entry of values) {
      if (entry !== "") form.append(key, entry);
    }
  }
  for (const file of files) form.append("file", file);
  return form;
}

async function post(form: FormData) {
  const response = await POST(
    new NextRequest("http://localhost/api/report-archives", {
      method: "POST",
      body: form,
    }),
  );
  return { status: response.status, body: await response.json() };
}

async function get(query = "") {
  const response = await GET(
    new NextRequest(`http://localhost/api/report-archives${query}`),
  );
  return { status: response.status, body: await response.json() };
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");
  vi.stubEnv("NEXT_PUBLIC_CONTRACT_ADDRESS", "");

  mocks.currentUser = { id: "treasurer-1" };
  mocks.authError = null;
  mocks.profile = {
    role_type: "SK_Treasurer",
    approval_status: "approved",
    barangay: "Adia",
  };
  mocks.profileError = null;
  mocks.sourceRecords = { allocations: [], expenses: [], awards: [] };
  mocks.sourceErrorTable = null;
  mocks.expenseById = {};
  mocks.projectById = {};
  mocks.archives = [];
  mocks.archivesError = null;
  mocks.archiveQueries = [];
  mocks.documents = [];
  mocks.documentsError = null;
  mocks.links = [];
  mocks.linksError = null;
  mocks.uploads = [];
  mocks.uploadError = null;
  mocks.removals = [];
  mocks.removeError = null;
  mocks.rpcCalls = [];
  mocks.rpcError = null;
  mocks.rpcResult = null;
  mocks.bucketExists = true;
  mocks.bucketError = null;
});

describe("POST /api/report-archives authorization", () => {
  it("requires a session", async () => {
    mocks.currentUser = null;
    const { status } = await post(archiveForm());
    expect(status).toBe(401);
  });

  it("returns 500 when Supabase configuration is missing", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const { status } = await post(archiveForm());
    expect(status).toBe(500);
  });

  it.each([
    ["COA", "approved", "Adia"],
    ["Admin", "approved", "Adia"],
    ["SK_Federation", "approved", "Adia"],
    ["Vendor", "approved", "Adia"],
  ])(
    "rejects non-writing role %s",
    async (role, approval, barangay) => {
      mocks.profile = {
        role_type: role,
        approval_status: approval,
        barangay,
      };
      const { status } = await post(archiveForm());
      expect(status).toBe(403);
      expect(mocks.uploads).toHaveLength(0);
    },
  );

  it("rejects an unapproved SK official", async () => {
    mocks.profile = {
      role_type: "SK_Chairperson",
      approval_status: "pending",
      barangay: "Adia",
    };
    const { status } = await post(archiveForm());
    expect(status).toBe(403);
  });

  it("rejects a profile without a canonical barangay", async () => {
    mocks.profile = {
      role_type: "SK_Treasurer",
      approval_status: "approved",
      barangay: "Unknown Place",
    };
    const { status } = await post(archiveForm());
    expect(status).toBe(403);
  });
});

describe("POST /api/report-archives validation", () => {
  it("requires a PDF file", async () => {
    const { status, body } = await post(archiveForm({}, []));
    expect(status).toBe(400);
    expect(body.error).toContain("PDF");
  });

  it("rejects a non-PDF upload", async () => {
    const file = new File(["%PDF-1.4 but wrong type"], "report.png", {
      type: "image/png",
    });
    const { status } = await post(archiveForm({}, [file]));
    expect(status).toBe(400);
  });

  it("rejects bytes without a PDF signature", async () => {
    const file = pdfFile(["<html>not a pdf</html>"]);
    const { status, body } = await post(archiveForm({}, [file]));
    expect(status).toBe(400);
    expect(body.error).toContain("not a valid PDF");
    expect(mocks.uploads).toHaveLength(0);
  });

  it("rejects an empty PDF", async () => {
    const { status } = await post(archiveForm({}, [pdfFile([])]));
    expect(status).toBe(400);
  });

  it("rejects an unsupported report kind", async () => {
    const { status, body } = await post(
      archiveForm({ report_kind: "liquidation-report" }),
    );
    expect(status).toBe(400);
    expect(body.error).toContain("Invalid report type");
  });

  it("rejects a non-real period date", async () => {
    const { status, body } = await post(
      archiveForm({ period_start: "2026-02-30" }),
    );
    expect(status).toBe(400);
    expect(body.error).toContain("start date");
  });

  it("rejects a period end before its start", async () => {
    const { status, body } = await post(
      archiveForm({ period_start: "2026-03-01", period_end: "2026-02-01" }),
    );
    expect(status).toBe(400);
    expect(body.error).toContain("cannot be earlier");
  });

  it("rejects an invalid include_receipts value", async () => {
    const { status } = await post(archiveForm({ include_receipts: "maybe" }));
    expect(status).toBe(400);
  });

  it("rejects a malformed project link", async () => {
    const { status } = await post(archiveForm({ project_ids: "abc" }));
    expect(status).toBe(400);
  });

  it("rejects a malformed expense link", async () => {
    const { status } = await post(archiveForm({ expense_ids: "expense-1" }));
    expect(status).toBe(400);
  });
});

describe("POST /api/report-archives link validation", () => {
  it("accepts source expense and project links and records them", async () => {
    mocks.sourceRecords.expenses = [
      {
        id: EXPENSE_ID,
        barangay: "Adia, Agoncillo",
        project_id: 5,
        record_type: "expense",
        amount: 10000,
        created_at: "2026-01-15T02:00:00+08:00",
      },
    ];

    const { status, body } = await post(
      archiveForm({
        project_ids: "5",
        expense_ids: EXPENSE_ID,
      }),
    );

    expect(status).toBe(201);
    expect(mocks.rpcCalls[0].params.p_project_ids).toEqual([5]);
    expect(mocks.rpcCalls[0].params.p_expense_ids).toEqual([EXPENSE_ID]);
    expect(body.data.links).toEqual({
      projectIds: [5],
      expenseIds: [EXPENSE_ID],
    });
  });

  it("rejects an expense from another barangay", async () => {
    mocks.expenseById[EXPENSE_ID] = {
      id: EXPENSE_ID,
      barangay: "Bagong Sikat, Agoncillo",
    };
    const { status, body } = await post(
      archiveForm({ expense_ids: EXPENSE_ID }),
    );
    expect(status).toBe(403);
    expect(body.error).toContain("another barangay");
    expect(mocks.uploads).toHaveLength(0);
  });

  it("rejects an expense that is not a source record of the report", async () => {
    mocks.expenseById[EXPENSE_ID] = {
      id: EXPENSE_ID,
      barangay: "Adia, Agoncillo",
    };
    const { status, body } = await post(
      archiveForm({ expense_ids: EXPENSE_ID }),
    );
    expect(status).toBe(400);
    expect(body.error).toContain("not a source record");
  });

  it("rejects a missing linked expense", async () => {
    const { status } = await post(
      archiveForm({ expense_ids: EXPENSE_ID }),
    );
    expect(status).toBe(400);
  });

  it("rejects a project from another barangay", async () => {
    mocks.projectById["9"] = {
      id: 9,
      barangay: "Bagong Sikat, Agoncillo",
      location: "Bagong Sikat, Agoncillo",
    };
    const { status, body } = await post(archiveForm({ project_ids: "9" }));
    expect(status).toBe(403);
    expect(body.error).toContain("another barangay");
  });

  it("rejects a project that is not linked to a source record", async () => {
    mocks.projectById["9"] = {
      id: 9,
      barangay: "Adia, Agoncillo",
      location: "Adia, Agoncillo",
    };
    const { status, body } = await post(archiveForm({ project_ids: "9" }));
    expect(status).toBe(400);
    expect(body.error).toContain("not linked to a source record");
  });

  it("fails explicitly when source records cannot be read", async () => {
    mocks.sourceErrorTable = "expenses";
    const { status } = await post(archiveForm({ expense_ids: EXPENSE_ID }));
    expect(status).toBe(500);
    expect(mocks.uploads).toHaveLength(0);
  });
});

describe("POST /api/report-archives saving", () => {
  it("uploads a private PDF, computes its hash, and saves metadata", async () => {
    const bytes = "%PDF-1.4 synthetic generated report";
    const expectedHash = createHash("sha256").update(bytes).digest("hex");

    const { status, body } = await post(archiveForm());

    expect(status).toBe(201);
    expect(mocks.uploads).toHaveLength(1);
    expect(mocks.uploads[0]).toMatchObject({
      bucket: "receipts",
      contentType: "application/pdf",
      upsert: false,
    });
    expect(mocks.uploads[0].path.startsWith("treasurer-1/")).toBe(true);

    expect(mocks.rpcCalls).toHaveLength(1);
    expect(mocks.rpcCalls[0].name).toBe("archive_generated_report");
    expect(mocks.rpcCalls[0].params).toMatchObject({
      p_report_kind: "liquidation",
      p_period_start: "2026-01-01",
      p_period_end: "2026-01-31",
      p_include_receipts: true,
      p_uploaded_by: "treasurer-1",
      p_mime_type: "application/pdf",
      p_sha256: expectedHash,
      p_project_ids: [],
      p_expense_ids: [],
    });

    expect(body.data).toMatchObject({
      id: ARCHIVE_ID,
      documentId: DOCUMENT_ID,
      reportKind: "liquidation",
      periodStart: "2026-01-01",
      periodEnd: "2026-01-31",
      url: `/api/documents/${DOCUMENT_ID}`,
    });
    expect(body.data.document.sha256).toBe(expectedHash);
    expect(mocks.removals).toHaveLength(0);
  });

  it("saves a financial summary with receipts excluded", async () => {
    const { status } = await post(
      archiveForm({
        report_kind: "financial-summary",
        include_receipts: "false",
      }),
    );
    expect(status).toBe(201);
    expect(mocks.rpcCalls[0].params).toMatchObject({
      p_report_kind: "financial-summary",
      p_include_receipts: false,
    });
  });

  it("archives the exact PDF built from a financial summary with received funds", async () => {
    const meta: ReportMeta = {
      barangay: "Adia",
      periodStart: "2026-01-01",
      periodEnd: "2026-01-31",
      generatedBy: "Treasurer",
      generatedAt: "2026-02-01T00:00:00.000Z",
      includeReceipts: false,
    };
    const report = buildFinancialSummaryReport(
      [
        {
          record_type: "allocation",
          amount: 1_000_000,
          created_at: "2026-01-10T02:00:00.000Z",
        },
        {
          record_type: "expense",
          amount: 250_000,
          created_at: "2026-01-15T02:00:00.000Z",
          category: "Supplies",
        },
      ],
      meta,
      [
        { received_date: "2026-01-05", amount_centavos: 600_000 },
        { received_date: "2026-01-20", amount_centavos: 50_000 },
        { received_date: "2026-02-01", amount_centavos: 999_999 },
      ],
    );
    expect(report.totals.receivedFundsCentavos).toBe(650_000);

    const pdfBytes = Buffer.from(
      buildReportPdf(report).output("arraybuffer"),
    );
    const expectedHash = createHash("sha256").update(pdfBytes).digest("hex");
    const file = new File([pdfBytes], "financial-summary_adia_2026-01-01_2026-01-31.pdf", {
      type: "application/pdf",
    });

    const { status, body } = await post(
      archiveForm(
        {
          report_kind: "financial-summary",
          period_start: "2026-01-01",
          period_end: "2026-01-31",
          include_receipts: "false",
        },
        [file],
      ),
    );

    expect(status).toBe(201);
    expect(mocks.uploads).toHaveLength(1);
    expect(mocks.uploads[0].bytes).toBe(pdfBytes.byteLength);
    expect(mocks.rpcCalls[0].params.p_sha256).toBe(expectedHash);
    expect(body.data.reportKind).toBe("financial-summary");
    expect(body.data.document.sha256).toBe(expectedHash);
  });

  it("reports an upload failure without saving metadata", async () => {
    mocks.uploadError = { message: "storage offline" };
    const { status, body } = await post(archiveForm());
    expect(status).toBe(500);
    expect(body.error).toContain("Failed to upload");
    expect(mocks.rpcCalls).toHaveLength(0);
    expect(mocks.removals).toHaveLength(0);
  });

  it("removes the uploaded PDF when metadata save fails", async () => {
    mocks.rpcError = {
      message: "REPORT_ARCHIVE_LINK_NOT_SOURCE",
    };
    const { status, body } = await post(archiveForm());
    expect(status).toBe(400);
    expect(body.cleanup).toBe("completed");
    expect(body.error).toContain("not a source record");
    expect(mocks.removals).toHaveLength(1);
    expect(mocks.removals[0]).toBe(mocks.uploads[0].path);
  });

  it("reports cleanup failure clearly", async () => {
    mocks.rpcError = { code: "23514", message: "check failed" };
    mocks.removeError = { message: "storage offline" };
    const { status, body } = await post(archiveForm());
    expect(status).toBe(500);
    expect(body.cleanup).toBe("failed");
    expect(body.error).toContain("could not be cleaned up");
    expect(mocks.removals).toHaveLength(1);
  });

  it("does not report success when the RPC returns no archive rows", async () => {
    mocks.rpcResult = {};
    const { status, body } = await post(archiveForm());
    expect(status).toBe(500);
    expect(body.cleanup).toBe("completed");
    expect(body.data).toBeUndefined();
  });
});

describe("GET /api/report-archives", () => {
  beforeEach(() => {
    mocks.profile = {
      role_type: "SK_Treasurer",
      approval_status: "approved",
      barangay: "Adia",
    };
  });

  it("requires a session", async () => {
    mocks.currentUser = null;
    const { status } = await get();
    expect(status).toBe(401);
  });

  it.each([
    ["Vendor", "approved", "Adia"],
    ["BMO", "approved", "Adia"],
    ["SK_Treasurer", "pending", "Adia"],
  ])("rejects role %s (%s)", async (role, approval, barangay) => {
    mocks.profile = {
      role_type: role,
      approval_status: approval,
      barangay,
    };
    const { status } = await get();
    expect(status).toBe(403);
  });

  it("scopes an SK official to their own barangay", async () => {
    const { status } = await get();
    expect(status).toBe(200);
    expect(mocks.archiveQueries[0]).toMatchObject({
      barangay: "Adia, Agoncillo",
    });
  });

  it("rejects an SK official requesting another barangay", async () => {
    const { status, body } = await get(
      `?barangay=${encodeURIComponent("Bagong Sikat, Agoncillo")}`,
    );
    expect(status).toBe(403);
    expect(body.error).toContain("own barangay");
  });

  it("lets approved oversight roles read across barangays", async () => {
    mocks.profile = {
      role_type: "COA",
      approval_status: "approved",
      barangay: null,
    };
    const { status } = await get();
    expect(status).toBe(200);
    expect(mocks.archiveQueries[0]).not.toHaveProperty("barangay");
  });

  it("filters by type and reporting period", async () => {
    const { status } = await get(
      "?report_kind=liquidation&period_start=2026-01-01&period_end=2026-03-31",
    );
    expect(status).toBe(200);
    expect(mocks.archiveQueries[0]).toMatchObject({
      barangay: "Adia, Agoncillo",
      report_kind: "liquidation",
      period_start: "2026-01-01",
      period_end: "2026-03-31",
    });
  });

  it("rejects invalid list filters", async () => {
    expect((await get("?report_kind=other")).status).toBe(400);
    expect((await get("?period_start=2026-02-30")).status).toBe(400);
    expect(
      (
        await get(
          "?period_start=2026-04-01&period_end=2026-03-01",
        )
      ).status,
    ).toBe(400);
  });

  it("returns archived report metadata, links, and a retrieval URL", async () => {
    mocks.archives = [
      {
        id: ARCHIVE_ID,
        document_id: DOCUMENT_ID,
        report_kind: "liquidation",
        period_start: "2026-01-01",
        period_end: "2026-01-31",
        include_receipts: true,
        barangay: "Adia, Agoncillo",
        uploaded_by: "treasurer-1",
        recorded_at: "2026-12-17T02:00:00.000Z",
      },
    ];
    mocks.documents = [
      {
        id: DOCUMENT_ID,
        file_name: "liquidation-report.pdf",
        mime_type: "application/pdf",
        size_bytes: 2048,
        sha256: "a".repeat(64),
        created_at: "2026-12-17T02:00:00.000Z",
      },
    ];
    mocks.links = [
      { report_archive_id: ARCHIVE_ID, project_id: 5, expense_id: null },
      {
        report_archive_id: ARCHIVE_ID,
        project_id: null,
        expense_id: EXPENSE_ID,
      },
    ];

    const { status, body } = await get("?report_kind=liquidation");

    expect(status).toBe(200);
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({
      id: ARCHIVE_ID,
      documentId: DOCUMENT_ID,
      reportKind: "liquidation",
      periodStart: "2026-01-01",
      periodEnd: "2026-01-31",
      url: `/api/documents/${DOCUMENT_ID}`,
      document: {
        fileName: "liquidation-report.pdf",
        mimeType: "application/pdf",
        sizeBytes: 2048,
        sha256: "a".repeat(64),
      },
      links: { projectIds: [5], expenseIds: [EXPENSE_ID] },
    });
  });

  it("fails explicitly when archives cannot be loaded", async () => {
    mocks.archivesError = { code: "XX000" };
    const { status, body } = await get();
    expect(status).toBe(500);
    expect(body.error).toContain("Failed to load archived reports");
  });

  it("fails explicitly when archive documents cannot be loaded", async () => {
    mocks.archives = [
      {
        id: ARCHIVE_ID,
        document_id: DOCUMENT_ID,
        report_kind: "liquidation",
        period_start: "2026-01-01",
        period_end: "2026-01-31",
        include_receipts: true,
        barangay: "Adia, Agoncillo",
        uploaded_by: "treasurer-1",
        recorded_at: "2026-12-17T02:00:00.000Z",
      },
    ];
    mocks.documentsError = { code: "XX000" };
    const { status } = await get();
    expect(status).toBe(500);
  });
});
