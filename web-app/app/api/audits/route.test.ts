import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  currentUser: null as { id: string } | null,
  authError: null as { status?: number } | null,
  profile: null as Record<string, unknown> | null,
  profileError: null as { code?: string } | null,
  expense: null as Record<string, unknown> | null,
  expenseError: null as { code?: string } | null,
  inserted: null as Record<string, unknown> | null,
  insertResult: null as Record<string, unknown> | null,
  insertError: null as { code?: string } | null,
  update: null as Record<string, unknown> | null,
  updatedExpenseId: null as string | null,
  updateError: null as { code?: string } | null,
  uploads: [] as { bucket: string; path: string; bytes: number }[],
  uploadErrorAt: -1,
  removals: [] as string[],
  removeError: null as { message: string } | null,
  rpcCalls: [] as { name: string; params: Record<string, unknown> }[],
  rpcError: null as { code?: string; message?: string } | null,
  rpcResult: null as Record<string, unknown> | null,
  bucketExists: true,
  bucketError: null as { message: string } | null,
  review: null as Record<string, unknown> | null,
  reviewError: null as { code?: string } | null,
  documents: [] as Record<string, unknown>[],
  documentsError: null as { code?: string } | null,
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

  const expensesBuilder = {
    select: () => expensesBuilder,
    eq: () => expensesBuilder,
    maybeSingle: async () => ({
      data: mocks.expense,
      error: mocks.expenseError,
    }),
    update: (payload: Record<string, unknown>) => {
      mocks.update = payload;
      return {
        eq: async (_column: string, value: string) => {
          mocks.updatedExpenseId = value;
          return { error: mocks.updateError };
        },
      };
    },
  };

  const auditsBuilder = {
    insert: (payload: Record<string, unknown>) => {
      mocks.inserted = payload;
      return {
        select: () => ({
          single: async () => ({
            data: mocks.insertResult,
            error: mocks.insertError,
          }),
        }),
      };
    },
    select: () => auditsBuilder,
    eq: () => auditsBuilder,
    maybeSingle: async () => ({
      data: mocks.review,
      error: mocks.reviewError,
    }),
  };

  const documentsBuilder: Record<string, unknown> = {
    select: () => documentsBuilder,
    eq: () => documentsBuilder,
    order: () => documentsBuilder,
    then: (
      onFulfilled: (value: unknown) => unknown,
      onRejected?: (reason: unknown) => unknown,
    ) =>
      Promise.resolve({
        data: mocks.documents,
        error: mocks.documentsError,
      }).then(onFulfilled, onRejected),
  };

  const makeClient = () => ({
    from: (table: string) => {
      if (table === "profiles") return profilesBuilder;
      if (table === "expenses") return expensesBuilder;
      if (table === "documents") return documentsBuilder;
      return auditsBuilder;
    },
    rpc: async (name: string, params: Record<string, unknown>) => {
      mocks.rpcCalls.push({ name, params });
      if (mocks.rpcError) {
        return { data: null, error: mocks.rpcError };
      }
      if (mocks.rpcResult) {
        return { data: mocks.rpcResult, error: null };
      }
      const paths = (params.p_storage_paths as string[]) ?? [];
      return {
        data: {
          audit: {
            id: AUDIT_ID,
            expense_id: params.p_expense_id,
            reviewed_by: params.p_reviewed_by,
            status: params.p_status,
            findings: params.p_findings,
            created_at: "2026-11-19T10:00:00.000Z",
          },
          documents: paths.map((_, index) => ({
            id: `audit-doc-${index + 1}`,
            document_kind: "coa_audit_support",
            expense_audit_id: AUDIT_ID,
            expense_id: params.p_expense_id,
            file_name: (params.p_file_names as string[])[index],
            sha256: (params.p_sha256 as string[])[index],
          })),
        },
        error: null,
      };
    },
    storage: {
      getBucket: async () => {
        if (mocks.bucketError) {
          throw new Error(mocks.bucketError.message);
        }
        return {
          data: mocks.bucketExists ? { name: "receipts" } : null,
          error: null,
        };
      },
      createBucket: async () => ({ error: null }),
      from: (bucket: string) => ({
        upload: async (path: string, bytes: Uint8Array) => {
          const index = mocks.uploads.length;
          mocks.uploads.push({ bucket, path, bytes: bytes.byteLength });
          if (index === mocks.uploadErrorAt) {
            return { data: null, error: { message: "storage offline" } };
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

import { GET, POST } from "@/app/api/audits/route";

const EXPENSE_ID = "3f6d6f5e-2b4a-4c8e-9f10-1234567890ab";
const AUDIT_ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

function request(body: unknown) {
  return new NextRequest("http://localhost/api/audits", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function call(body: unknown) {
  const response = await POST(request(body));
  return { status: response.status, body: await response.json() };
}

function auditFile(
  contents: BlobPart[] = ["audit document bytes"],
  name = "audit-note.pdf",
  type = "application/pdf",
) {
  return new File(contents, name, { type });
}

function reviewForm(
  overrides: Record<string, string> = {},
  files: File[] = [auditFile()],
) {
  const form = new FormData();
  const fields: Record<string, string> = {
    expense_id: EXPENSE_ID,
    status: "clean",
    findings: "",
    ...overrides,
  };
  for (const [key, value] of Object.entries(fields)) {
    if (value !== "") form.append(key, value);
  }
  for (const file of files) form.append("files", file);
  return form;
}

async function callMultipart(form: FormData) {
  const response = await POST(
    new NextRequest("http://localhost/api/audits", {
      method: "POST",
      body: form,
    }),
  );
  return { status: response.status, body: await response.json() };
}

async function callGet(reviewId = AUDIT_ID) {
  const response = await GET(
    new NextRequest(
      `http://localhost/api/audits?review_id=${encodeURIComponent(reviewId)}`,
    ),
  );
  return { status: response.status, body: await response.json() };
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");

  mocks.currentUser = { id: "coa-user-1" };
  mocks.authError = null;
  mocks.profile = { role_type: "COA", approval_status: "approved" };
  mocks.profileError = null;
  mocks.expense = { id: EXPENSE_ID, voided: false };
  mocks.expenseError = null;
  mocks.inserted = null;
  mocks.insertError = null;
  mocks.update = null;
  mocks.updatedExpenseId = null;
  mocks.updateError = null;
  mocks.insertResult = {
    id: AUDIT_ID,
    expense_id: EXPENSE_ID,
    reviewed_by: "coa-user-1",
    status: "clean",
    findings: "",
    created_at: "2026-11-19T10:00:00.000Z",
  };
  mocks.uploads = [];
  mocks.uploadErrorAt = -1;
  mocks.removals = [];
  mocks.removeError = null;
  mocks.rpcCalls = [];
  mocks.rpcError = null;
  mocks.rpcResult = null;
  mocks.bucketExists = true;
  mocks.bucketError = null;
  mocks.review = {
    id: AUDIT_ID,
    expense_id: EXPENSE_ID,
    reviewed_by: "coa-user-1",
    status: "clean",
    findings: "",
    created_at: "2026-11-19T10:00:00.000Z",
  };
  mocks.reviewError = null;
  mocks.documents = [];
  mocks.documentsError = null;
});

describe("POST /api/audits auth and permissions", () => {
  it("requires a session", async () => {
    mocks.currentUser = null;

    const { status, body } = await call({
      expense_id: EXPENSE_ID,
      status: "clean",
      findings: "",
    });

    expect(status).toBe(401);
    expect(body.error).toContain("Unauthenticated");
  });

  it("returns 500 when Supabase configuration is missing", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");

    const { status, body } = await call({});

    expect(status).toBe(500);
    expect(body.error).toBe("Server configuration error.");
  });

  it.each(["SK_Chairperson", "SK_Treasurer", "Admin", "SK_Federation"])(
    "rejects the non-COA role %s",
    async (role) => {
      mocks.profile = { role_type: role, approval_status: "approved" };

      const { status, body } = await call({
        expense_id: EXPENSE_ID,
        status: "clean",
        findings: "",
      });

      expect(status).toBe(403);
      expect(body.error).toContain("Only COA auditors");
      expect(mocks.inserted).toBeNull();
    },
  );

  it("rejects an unapproved COA account", async () => {
    mocks.profile = { role_type: "COA", approval_status: "pending" };

    const { status, body } = await call({
      expense_id: EXPENSE_ID,
      status: "clean",
      findings: "",
    });

    expect(status).toBe(403);
    expect(body.error).toContain("must be approved");
    expect(mocks.inserted).toBeNull();
  });

  it("returns 500 when the reviewer profile cannot be read", async () => {
    mocks.profileError = { code: "XX000" };

    const { status, body } = await call({});

    expect(status).toBe(500);
    expect(body.error).toBe("Failed to verify audit permissions.");
  });
});

describe("POST /api/audits validation", () => {
  it("rejects a non-JSON body", async () => {
    const { status, body } = await call("not json");

    expect(status).toBe(400);
    expect(body.error).toContain("valid JSON");
  });

  it("rejects a malformed expense reference", async () => {
    const { status, body } = await call({
      expense_id: "expense-1",
      status: "clean",
      findings: "",
    });

    expect(status).toBe(400);
    expect(body.error).toBe("Invalid expense reference.");
  });

  it("rejects an unknown audit outcome", async () => {
    const { status, body } = await call({
      expense_id: EXPENSE_ID,
      status: "approved",
      findings: "Looks fine",
    });

    expect(status).toBe(400);
    expect(body.error).toBe("Select a valid audit outcome.");
  });

  it.each(["flagged", "incomplete"])(
    "requires findings for a %s outcome",
    async (status) => {
      const result = await call({
        expense_id: EXPENSE_ID,
        status,
        findings: "   ",
      });

      expect(result.status).toBe(400);
      expect(result.body.error).toContain("Findings are required");
      expect(mocks.inserted).toBeNull();
    },
  );

  it("rejects findings over the character limit", async () => {
    const { status, body } = await call({
      expense_id: EXPENSE_ID,
      status: "flagged",
      findings: "x".repeat(4001),
    });

    expect(status).toBe(400);
    expect(body.error).toContain("4000 characters");
  });

  it("returns 404 when the voucher does not exist", async () => {
    mocks.expense = null;

    const { status, body } = await call({
      expense_id: EXPENSE_ID,
      status: "clean",
      findings: "",
    });

    expect(status).toBe(404);
    expect(body.error).toBe("Voucher not found.");
  });

  it("returns 500 when the voucher lookup fails", async () => {
    mocks.expenseError = { code: "XX000" };

    const { status, body } = await call({
      expense_id: EXPENSE_ID,
      status: "clean",
      findings: "",
    });

    expect(status).toBe(500);
    expect(body.error).toBe("Failed to load the voucher.");
  });

  it("rejects a voided voucher", async () => {
    mocks.expense = { id: EXPENSE_ID, voided: true };

    const { status, body } = await call({
      expense_id: EXPENSE_ID,
      status: "clean",
      findings: "",
    });

    expect(status).toBe(409);
    expect(body.error).toBe("Voided vouchers cannot be audited.");
    expect(mocks.inserted).toBeNull();
  });
});

describe("POST /api/audits persistence", () => {
  it("records a clean review and marks the expense clean", async () => {
    const { status, body } = await call({
      expense_id: EXPENSE_ID,
      status: "clean",
      findings: "  Receipts complete.  ",
    });

    expect(status).toBe(201);
    expect(mocks.inserted).toEqual({
      expense_id: EXPENSE_ID,
      reviewed_by: "coa-user-1",
      status: "clean",
      findings: "Receipts complete.",
    });
    expect(mocks.update).toEqual({ compliance_status: "Clean" });
    expect(mocks.updatedExpenseId).toBe(EXPENSE_ID);
    expect(body.data).toMatchObject({
      id: AUDIT_ID,
      expenseId: EXPENSE_ID,
      reviewedBy: "coa-user-1",
      status: "clean",
      findings: "",
      createdAt: "2026-11-19T10:00:00.000Z",
    });
  });

  it("records a flagged review and marks the expense flagged", async () => {
    mocks.insertResult = { ...mocks.insertResult, status: "flagged" };

    const { status } = await call({
      expense_id: EXPENSE_ID,
      status: "flagged",
      findings: "Amount exceeds the approved ceiling.",
    });

    expect(status).toBe(201);
    expect(mocks.inserted).toMatchObject({ status: "flagged" });
    expect(mocks.update).toEqual({ compliance_status: "Flagged" });
  });

  it("records an incomplete review and maps it to Pending Docs", async () => {
    mocks.insertResult = { ...mocks.insertResult, status: "incomplete" };

    const { status } = await call({
      expense_id: EXPENSE_ID,
      status: "incomplete",
      findings: "Official receipt is missing.",
    });

    expect(status).toBe(201);
    expect(mocks.update).toEqual({ compliance_status: "Pending Docs" });
  });

  it("returns 500 and skips the status update when the audit insert fails", async () => {
    mocks.insertError = { code: "XX000" };

    const { status, body } = await call({
      expense_id: EXPENSE_ID,
      status: "clean",
      findings: "",
    });

    expect(status).toBe(500);
    expect(body.error).toBe("Failed to record the audit review.");
    expect(mocks.update).toBeNull();
  });

  it("still returns 201 when only the compliance label update fails", async () => {
    mocks.updateError = { code: "XX000" };

    const { status } = await call({
      expense_id: EXPENSE_ID,
      status: "clean",
      findings: "",
    });

    expect(status).toBe(201);
    expect(mocks.inserted).not.toBeNull();
  });
});

describe("POST /api/audits multipart review documents", () => {
  it("requires a session and an approved COA reviewer", async () => {
    mocks.currentUser = null;
    expect((await callMultipart(reviewForm())).status).toBe(401);

    mocks.currentUser = { id: "coa-user-1" };
    mocks.profile = { role_type: "SK_Chairperson", approval_status: "approved" };
    const wrongRole = await callMultipart(reviewForm());
    expect(wrongRole.status).toBe(403);
    expect(wrongRole.body.error).toContain("Only COA auditors");
    expect(mocks.uploads).toHaveLength(0);

    mocks.profile = { role_type: "Admin", approval_status: "approved" };
    expect((await callMultipart(reviewForm())).status).toBe(403);

    mocks.profile = { role_type: "COA", approval_status: "pending" };
    const unapproved = await callMultipart(reviewForm());
    expect(unapproved.status).toBe(403);
    expect(unapproved.body.error).toContain("must be approved");
    expect(mocks.uploads).toHaveLength(0);
    expect(mocks.rpcCalls).toHaveLength(0);
  });

  it("validates the review and voucher before uploading files", async () => {
    const badExpense = await callMultipart(
      reviewForm({ expense_id: "expense-1" }),
    );
    expect(badExpense.status).toBe(400);
    expect(badExpense.body.error).toBe("Invalid expense reference.");

    const badStatus = await callMultipart(reviewForm({ status: "approved" }));
    expect(badStatus.status).toBe(400);

    const missingFindings = await callMultipart(
      reviewForm({ status: "flagged", findings: "   " }),
    );
    expect(missingFindings.status).toBe(400);
    expect(missingFindings.body.error).toContain("Findings are required");

    mocks.expense = null;
    const missingVoucher = await callMultipart(reviewForm());
    expect(missingVoucher.status).toBe(404);
    expect(missingVoucher.body.error).toBe("Voucher not found.");

    mocks.expense = { id: EXPENSE_ID, voided: true };
    const voided = await callMultipart(reviewForm());
    expect(voided.status).toBe(409);
    expect(voided.body.error).toBe("Voided vouchers cannot be audited.");
    expect(mocks.uploads).toHaveLength(0);
    expect(mocks.rpcCalls).toHaveLength(0);
  });

  it("requires valid files before uploading", async () => {
    const none = await callMultipart(reviewForm({}, []));
    expect(none.status).toBe(400);
    expect(none.body.error).toContain("at least one supporting document");

    const unsupported = await callMultipart(
      reviewForm({}, [auditFile(["hello"], "notes.txt", "text/plain")]),
    );
    expect(unsupported.status).toBe(400);
    expect(unsupported.body.error).toContain("PDF, JPEG, PNG, or WebP");

    const tooMany = await callMultipart(
      reviewForm(
        {},
        Array.from({ length: 6 }, (_, index) =>
          auditFile([String(index)], `file-${index}.pdf`),
        ),
      ),
    );
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.error).toContain("up to 5");
    expect(mocks.uploads).toHaveLength(0);
  });

  it("saves the review and linked documents atomically through the RPC", async () => {
    const { status, body } = await callMultipart(
      reviewForm(
        { status: "incomplete", findings: "  Missing receipt copy.  " },
        [
          auditFile(["first"], "audit-note.pdf", "application/pdf"),
          auditFile(["second"], "checklist.png", "image/png"),
        ],
      ),
    );

    expect(status).toBe(201);
    expect(body.data).toMatchObject({
      id: AUDIT_ID,
      expenseId: EXPENSE_ID,
      reviewedBy: "coa-user-1",
      status: "incomplete",
      findings: "Missing receipt copy.",
    });
    expect(body.data.documents).toHaveLength(2);
    expect(mocks.uploads).toHaveLength(2);
    expect(mocks.uploads[0].bucket).toBe("receipts");
    expect(mocks.uploads[0].path).toMatch(/^coa-user-1\/[0-9a-f-]+-audit-note\.pdf$/);
    expect(mocks.rpcCalls).toHaveLength(1);
    expect(mocks.rpcCalls[0].name).toBe("attach_coa_audit_review");
    expect(mocks.rpcCalls[0].params).toMatchObject({
      p_expense_id: EXPENSE_ID,
      p_reviewed_by: "coa-user-1",
      p_status: "incomplete",
      p_findings: "Missing receipt copy.",
    });
    expect(mocks.update).toEqual({ compliance_status: "Pending Docs" });
    expect(mocks.updatedExpenseId).toBe(EXPENSE_ID);
    expect(mocks.removals).toHaveLength(0);
  });

  it("cleans up earlier uploads when a later upload fails", async () => {
    mocks.uploadErrorAt = 1;
    const { status, body } = await callMultipart(
      reviewForm({}, [
        auditFile(["first"], "first.pdf"),
        auditFile(["second"], "second.pdf"),
      ]),
    );

    expect(status).toBe(500);
    expect(body.error).toContain("No audit review was saved");
    expect(body.cleanup).toBe("completed");
    expect(mocks.rpcCalls).toHaveLength(0);
    expect(mocks.removals).toEqual([mocks.uploads[0].path]);
  });

  it("removes uploaded files and maps an RPC save failure", async () => {
    mocks.rpcError = { code: "23505" };
    const { status, body } = await callMultipart(reviewForm());

    expect(status).toBe(409);
    expect(body.error).toContain("already attached");
    expect(body.cleanup).toBe("completed");
    expect(mocks.removals).toEqual([mocks.uploads[0].path]);
  });

  it("maps RPC authorization and mismatch errors clearly", async () => {
    mocks.rpcError = { message: "COA_AUDIT_SUPPORT_ACTOR_NOT_AUTHORIZED" };
    const roleError = await callMultipart(reviewForm());
    expect(roleError.status).toBe(403);
    expect(roleError.body.error).toContain("Only an approved COA auditor");

    mocks.rpcError = { message: "COA_AUDIT_SUPPORT_EXPENSE_MISMATCH" };
    const mismatch = await callMultipart(reviewForm());
    expect(mismatch.status).toBe(400);
    expect(mismatch.body.error).toContain("same expense");

    mocks.rpcError = { message: "COA_AUDIT_SUPPORT_EXPENSE_VOIDED" };
    const voided = await callMultipart(reviewForm());
    expect(voided.status).toBe(409);
  });

  it("reports cleanup failures instead of hiding uploaded files", async () => {
    mocks.rpcError = { message: "COA_AUDIT_SUPPORT_INVALID_DOCUMENTS" };
    mocks.removeError = { message: "storage unavailable" };
    const cleanup = await callMultipart(reviewForm());
    expect(cleanup.status).toBe(500);
    expect(cleanup.body.cleanup).toBe("failed");
    expect(cleanup.body.error).toContain("could not be cleaned up");
  });
});

describe("GET /api/audits review documents", () => {
  it("lists documents for an audit review for approved COA and Admin viewers", async () => {
    mocks.documents = [
      {
        id: "audit-doc-1",
        document_kind: "coa_audit_support",
        expense_audit_id: AUDIT_ID,
        expense_id: EXPENSE_ID,
        file_name: "audit-note.pdf",
        mime_type: "application/pdf",
        size_bytes: 120,
        sha256: "a".repeat(64),
        created_at: "2026-11-19T10:00:00.000Z",
      },
    ];

    const coa = await callGet();
    expect(coa.status).toBe(200);
    expect(coa.body.data.review.id).toBe(AUDIT_ID);
    expect(coa.body.data.documents).toHaveLength(1);
    expect(coa.body.data.documents[0].file_name).toBe("audit-note.pdf");

    mocks.profile = { role_type: "Admin", approval_status: "approved" };
    expect((await callGet()).status).toBe(200);
  });

  it("rejects unauthenticated, unapproved, and unauthorized roles", async () => {
    mocks.currentUser = null;
    expect((await callGet()).status).toBe(401);

    mocks.currentUser = { id: "coa-user-1" };
    mocks.profile = { role_type: "COA", approval_status: "pending" };
    expect((await callGet()).status).toBe(403);

    for (const role of [
      "SK_Chairperson",
      "SK_Treasurer",
      "SK_Federation",
      "Vendor",
    ]) {
      mocks.profile = { role_type: role, approval_status: "approved" };
      const response = await callGet();
      expect(response.status).toBe(403);
      expect(response.body.error).toContain("Only approved COA or Admin");
    }
  });

  it("validates the review reference and reports lookup failures", async () => {
    expect((await callGet("not-a-uuid")).status).toBe(400);

    mocks.review = null;
    const missing = await callGet();
    expect(missing.status).toBe(404);
    expect(missing.body.error).toBe("Audit review not found.");

    mocks.review = null;
    mocks.reviewError = { code: "XX000" };
    expect((await callGet()).status).toBe(500);

    mocks.review = {
      id: AUDIT_ID,
      expense_id: EXPENSE_ID,
      status: "clean",
      findings: "",
      created_at: "2026-11-19T10:00:00.000Z",
    };
    mocks.reviewError = null;
    mocks.documentsError = { code: "XX000" };
    const documentsFailure = await callGet();
    expect(documentsFailure.status).toBe(500);
    expect(documentsFailure.body.error).toBe(
      "Failed to load the audit review documents.",
    );
  });
});
