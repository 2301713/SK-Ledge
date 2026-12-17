import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const ARCHIVE_ID = "11111111-1111-4111-8111-111111111111";
const DOCUMENT_ID = "22222222-2222-4222-8222-222222222222";
const EXPENSE_ID = "33333333-3333-4333-8333-333333333333";

const mocks = vi.hoisted(() => ({
  currentUser: null as { id: string } | null,
  profile: null as Record<string, unknown> | null,
  profileError: null as { code?: string } | null,
  archive: null as Record<string, unknown> | null,
  archiveError: null as { code?: string } | null,
  document: null as Record<string, unknown> | null,
  documentError: null as { code?: string } | null,
  links: [] as Record<string, unknown>[],
  linksError: null as { code?: string } | null,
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

  const makeSingleBuilder = (
    resolve: () => { data: unknown; error: unknown },
  ) => {
    const builder: Record<string, unknown> = {
      select: () => builder,
      eq: () => builder,
      maybeSingle: async () => resolve(),
    };
    return builder;
  };

  const linksBuilder: Record<string, unknown> = {
    select: () => linksBuilder,
    eq: () => linksBuilder,
    then: (
      onFulfilled: (value: unknown) => unknown,
      onRejected?: (reason: unknown) => unknown,
    ) =>
      Promise.resolve({ data: mocks.links, error: mocks.linksError }).then(
        onFulfilled,
        onRejected,
      ),
  };

  return {
    createClient: () => ({
      from: (table: string) => {
        if (table === "profiles") return profilesBuilder;
        if (table === "report_archives") {
          return makeSingleBuilder(() => ({
            data: mocks.archive,
            error: mocks.archiveError,
          }));
        }
        if (table === "documents") {
          return makeSingleBuilder(() => ({
            data: mocks.document,
            error: mocks.documentError,
          }));
        }
        if (table === "report_archive_links") return linksBuilder;
        return makeSingleBuilder(() => ({ data: null, error: null }));
      },
    }),
  };
});

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: {
      getUser: async () => ({
        data: { user: mocks.currentUser },
        error: null,
      }),
    },
  }),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [], set: () => {} }),
}));

import { GET } from "@/app/api/report-archives/[id]/route";

async function call(id = ARCHIVE_ID) {
  const response = await GET(
    new NextRequest(`http://localhost/api/report-archives/${id}`),
    { params: Promise.resolve({ id }) },
  );
  if (!response) throw new Error("GET returned no response.");
  return { status: response.status, body: await response.json() };
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");

  mocks.currentUser = { id: "treasurer-1" };
  mocks.profile = {
    role_type: "SK_Treasurer",
    approval_status: "approved",
    barangay: "Adia",
  };
  mocks.profileError = null;
  mocks.archive = {
    id: ARCHIVE_ID,
    document_id: DOCUMENT_ID,
    report_kind: "financial-summary",
    period_start: "2026-01-01",
    period_end: "2026-03-31",
    include_receipts: false,
    barangay: "Adia, Agoncillo",
    uploaded_by: "treasurer-1",
    recorded_at: "2026-12-17T02:00:00.000Z",
  };
  mocks.archiveError = null;
  mocks.document = {
    id: DOCUMENT_ID,
    file_name: "financial-summary.pdf",
    mime_type: "application/pdf",
    size_bytes: 4096,
    sha256: "b".repeat(64),
    created_at: "2026-12-17T02:00:00.000Z",
  };
  mocks.documentError = null;
  mocks.links = [
    { report_archive_id: ARCHIVE_ID, project_id: 5, expense_id: null },
    { report_archive_id: ARCHIVE_ID, project_id: null, expense_id: EXPENSE_ID },
  ];
  mocks.linksError = null;
});

describe("GET /api/report-archives/[id]", () => {
  it("returns archive detail, links, and a retrieval URL", async () => {
    const { status, body } = await call();
    expect(status).toBe(200);
    expect(body.data).toMatchObject({
      id: ARCHIVE_ID,
      documentId: DOCUMENT_ID,
      reportKind: "financial-summary",
      periodStart: "2026-01-01",
      periodEnd: "2026-03-31",
      includeReceipts: false,
      url: `/api/documents/${DOCUMENT_ID}`,
      document: {
        fileName: "financial-summary.pdf",
        sha256: "b".repeat(64),
      },
      links: { projectIds: [5], expenseIds: [EXPENSE_ID] },
    });
  });

  it("requires a session", async () => {
    mocks.currentUser = null;
    const { status } = await call();
    expect(status).toBe(401);
  });

  it("rejects malformed archive references", async () => {
    const { status } = await call("not-a-uuid");
    expect(status).toBe(400);
  });

  it.each([
    ["Vendor", "approved", "Adia"],
    ["SK_Treasurer", "pending", "Adia"],
  ])("rejects role %s (%s)", async (role, approval, barangay) => {
    mocks.profile = {
      role_type: role,
      approval_status: approval,
      barangay,
    };
    const { status } = await call();
    expect(status).toBe(403);
  });

  it("rejects an SK official from another barangay", async () => {
    mocks.profile = {
      role_type: "SK_Treasurer",
      approval_status: "approved",
      barangay: "Bagong Sikat, Agoncillo",
    };
    const { status, body } = await call();
    expect(status).toBe(403);
    expect(body.error).toContain("another barangay");
  });

  it.each([
    ["Admin", null],
    ["COA", null],
    ["SK_Federation", null],
    ["SK_Chairperson", "Adia"],
  ])("lets an approved allowed viewer %s open the detail", async (role, barangay) => {
    mocks.profile = {
      role_type: role,
      approval_status: "approved",
      barangay,
    };
    const { status } = await call();
    expect(status).toBe(200);
  });

  it("returns 404 when the archive is missing", async () => {
    mocks.archive = null;
    const { status } = await call();
    expect(status).toBe(404);
  });

  it("returns 404 when the document metadata is missing", async () => {
    mocks.document = null;
    const { status } = await call();
    expect(status).toBe(404);
  });

  it("fails explicitly when archive or document lookups fail", async () => {
    mocks.archiveError = { code: "XX000" };
    expect((await call()).status).toBe(500);

    mocks.archiveError = null;
    mocks.documentError = { code: "XX000" };
    expect((await call()).status).toBe(500);
  });
});
