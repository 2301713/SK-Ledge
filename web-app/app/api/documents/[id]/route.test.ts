import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const DOCUMENT_ID = "33333333-3333-4333-8333-333333333333";

const mocks = vi.hoisted(() => ({
  currentUser: { id: "chair-1" } as { id: string } | null,
  authError: null as { message?: string } | null,
  profile: null as Record<string, unknown> | null,
  profileError: null as { code?: string } | null,
  document: null as Record<string, unknown> | null,
  documentError: null as { code?: string } | null,
  project: null as Record<string, unknown> | null,
  projectError: null as { code?: string } | null,
  receivedFund: null as Record<string, unknown> | null,
  receivedFundError: null as { code?: string } | null,
  procurementMethod: null as Record<string, unknown> | null,
  procurementMethodError: null as { code?: string } | null,
  procurementMethodLookups: [] as string[],
  abyipPpa: null as Record<string, unknown> | null,
  abyipPpaError: null as { code?: string } | null,
  allocation: null as Record<string, unknown> | null,
  allocationError: null as { code?: string } | null,
  coaAuditReview: null as Record<string, unknown> | null,
  coaAuditReviewError: null as { code?: string } | null,
  reportArchive: null as Record<string, unknown> | null,
  reportArchiveError: null as { code?: string } | null,
  annualBudget: null as Record<string, unknown> | null,
  annualBudgetError: null as { code?: string } | null,
  bacRecommendation: null as Record<string, unknown> | null,
  bacRecommendationError: null as { code?: string } | null,
  minutesLink: null as Record<string, unknown> | null,
  resolutionLink: null as Record<string, unknown> | null,
  linkError: null as { code?: string } | null,
  signedUrl: "https://example.supabase.co/storage/v1/object/sign/file" as
    | string
    | null,
  signedUrlError: null as { message?: string } | null,
  signedUrlRequests: [] as string[],
  removals: [] as string[],
  removeError: null as { message?: string } | null,
  deletes: [] as string[],
  deleteError: null as { code?: string } | null,
}));

vi.mock("@supabase/supabase-js", () => {
  const makeBuilder = (table: string) => {
    const filters: Record<string, unknown> = {};
    let deleting = false;

    const resolve = () => {
      if (deleting) {
        mocks.deletes.push(String(filters.id));
        return { data: null, error: mocks.deleteError };
      }

      if (table === "profiles") {
        return { data: mocks.profile, error: mocks.profileError };
      }
      if (table === "documents") {
        return { data: mocks.document, error: mocks.documentError };
      }
      if (table === "projects") {
        return { data: mocks.project, error: mocks.projectError };
      }
      if (table === "received_funds") {
        return {
          data: mocks.receivedFund,
          error: mocks.receivedFundError,
        };
      }
      if (table === "procurement_methods") {
        if (filters.id !== undefined) {
          mocks.procurementMethodLookups.push(String(filters.id));
        }
        return {
          data: mocks.procurementMethod,
          error: mocks.procurementMethodError,
        };
      }
      if (table === "abyip_ppas") {
        return {
          data: mocks.abyipPpa,
          error: mocks.abyipPpaError,
        };
      }
      if (table === "allocations") {
        return {
          data: mocks.allocation,
          error: mocks.allocationError,
        };
      }
      if (table === "expense_audits") {
        return {
          data: mocks.coaAuditReview,
          error: mocks.coaAuditReviewError,
        };
      }
      if (table === "report_archives") {
        return {
          data: mocks.reportArchive,
          error: mocks.reportArchiveError,
        };
      }
      if (table === "annual_budgets") {
        return {
          data: mocks.annualBudget,
          error: mocks.annualBudgetError,
        };
      }
      if (table === "bid_bac_recommendations") {
        return {
          data: mocks.bacRecommendation,
          error: mocks.bacRecommendationError,
        };
      }
      if (table === "project_decisions") {
        if ("minutes_document_id" in filters) {
          return { data: mocks.minutesLink, error: mocks.linkError };
        }
        return { data: mocks.resolutionLink, error: mocks.linkError };
      }

      return { data: null, error: null };
    };

    const builder: Record<string, unknown> = {
      select: () => builder,
      eq: (column: string, value: unknown) => {
        filters[column] = value;
        return builder;
      },
      delete: () => {
        deleting = true;
        return builder;
      },
      maybeSingle: async () => resolve(),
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
      storage: {
        from: () => ({
          createSignedUrl: async (path: string) => {
            mocks.signedUrlRequests.push(path);
            return {
              data: mocks.signedUrl ? { signedUrl: mocks.signedUrl } : null,
              error: mocks.signedUrlError,
            };
          },
          remove: async (paths: string[]) => {
            mocks.removals.push(...paths);
            return { data: [], error: mocks.removeError };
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
        data: { user: mocks.currentUser },
        error: mocks.authError,
      }),
    },
  }),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [], set: () => {} }),
}));

import { DELETE, GET } from "@/app/api/documents/[id]/route";

async function callGet() {
  const response = await GET(
    new NextRequest(`http://localhost/api/documents/${DOCUMENT_ID}`),
    { params: Promise.resolve({ id: DOCUMENT_ID }) },
  );

  if (!response) throw new Error("GET returned no response.");

  return { status: response.status, location: response.headers.get("location") };
}

async function callDelete() {
  const response = await DELETE(
    new NextRequest(`http://localhost/api/documents/${DOCUMENT_ID}`, {
      method: "DELETE",
    }),
    { params: Promise.resolve({ id: DOCUMENT_ID }) },
  );

  if (!response) throw new Error("DELETE returned no response.");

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
  };
  mocks.profileError = null;
  mocks.document = {
    id: DOCUMENT_ID,
    uploaded_by: "chair-1",
    storage_path: "chair-1/minutes.pdf",
    document_kind: "meeting_minutes",
    project_id: 7,
  };
  mocks.documentError = null;
  mocks.project = {
    id: 7,
    barangay: "Adia",
    location: "Adia, Agoncillo",
  };
  mocks.projectError = null;
  mocks.receivedFund = null;
  mocks.receivedFundError = null;
  mocks.procurementMethod = null;
  mocks.procurementMethodError = null;
  mocks.procurementMethodLookups = [];
  mocks.abyipPpa = null;
  mocks.abyipPpaError = null;
  mocks.allocation = null;
  mocks.allocationError = null;
  mocks.coaAuditReview = null;
  mocks.coaAuditReviewError = null;
  mocks.reportArchive = null;
  mocks.reportArchiveError = null;
  mocks.annualBudget = null;
  mocks.annualBudgetError = null;
  mocks.bacRecommendation = null;
  mocks.bacRecommendationError = null;
  mocks.minutesLink = null;
  mocks.resolutionLink = null;
  mocks.linkError = null;
  mocks.signedUrl = "https://example.supabase.co/storage/v1/object/sign/file";
  mocks.signedUrlError = null;
  mocks.signedUrlRequests = [];
  mocks.removals = [];
  mocks.removeError = null;
  mocks.deletes = [];
  mocks.deleteError = null;
});

describe("GET /api/documents/[id] decision document access", () => {
  it("lets the approved Chairperson of the project barangay open minutes", async () => {
    const { status, location } = await callGet();

    expect(status).toBe(307);
    expect(location).toBe(mocks.signedUrl);
    expect(mocks.signedUrlRequests).toEqual(["chair-1/minutes.pdf"]);
  });

  it.each([
    ["SK_Treasurer", "approved", "Adia"],
    ["SK_Federation", "approved", "Adia"],
    ["Vendor", "approved", "Adia"],
    ["SK_Chairperson", "pending", "Adia"],
    ["SK_Chairperson", "approved", "Bagong Sikat"],
  ])(
    "rejects role %s with status %s and barangay %s",
    async (role, approval, barangay) => {
      mocks.profile = {
        role_type: role,
        approval_status: approval,
        barangay,
      };

      const { status } = await callGet();

      expect(status).toBe(403);
      expect(mocks.signedUrlRequests).toHaveLength(0);
    },
  );

  it("rejects a decision document without a project link", async () => {
    mocks.document = { ...mocks.document, project_id: null };

    const { status } = await callGet();

    expect(status).toBe(403);
    expect(mocks.signedUrlRequests).toHaveLength(0);
  });
});

describe("GET /api/documents/[id] received-fund document access", () => {
  beforeEach(() => {
    mocks.currentUser = { id: "treasurer-1" };
    mocks.profile = {
      role_type: "SK_Treasurer",
      approval_status: "approved",
      barangay: "Adia",
    };
    mocks.document = {
      id: DOCUMENT_ID,
      uploaded_by: "treasurer-1",
      storage_path: "treasurer-1/received-fund.pdf",
      document_kind: "funds_received_support",
      project_id: null,
      received_fund_id: "fund-1",
    };
    mocks.receivedFund = {
      id: "fund-1",
      barangay: "Adia, Agoncillo",
    };
  });

  it("lets an approved same-barangay Treasurer open the supporting document", async () => {
    const { status, location } = await callGet();

    expect(status).toBe(307);
    expect(location).toBe(mocks.signedUrl);
    expect(mocks.signedUrlRequests).toEqual(["treasurer-1/received-fund.pdf"]);
  });

  it.each([
    ["SK_Chairperson", "approved", "Adia"],
    ["COA", "approved", null],
    ["Admin", "approved", null],
    ["SK_Federation", "approved", null],
  ])(
    "allows approved oversight or same-barangay role %s",
    async (role, approval, barangay) => {
      mocks.profile = {
        role_type: role,
        approval_status: approval,
        barangay,
      };

      const { status } = await callGet();
      expect(status).toBe(307);
    },
  );

  it.each([
    ["SK_Treasurer", "approved", "Bagong Sikat, Agoncillo"],
    ["SK_Chairperson", "approved", "Bagong Sikat, Agoncillo"],
    ["SK_Treasurer", "pending", "Adia, Agoncillo"],
    ["Vendor", "approved", "Adia, Agoncillo"],
    ["BMO", "approved", "Adia, Agoncillo"],
  ])(
    "rejects other-barangay, unapproved, or unauthorized role %s (%s, %s)",
    async (role, approval, barangay) => {
      mocks.profile = {
        role_type: role,
        approval_status: approval,
        barangay,
      };

      const { status } = await callGet();

      expect(status).toBe(403);
      expect(mocks.signedUrlRequests).toHaveLength(0);
    },
  );

  it("rejects the uploader after their profile moves to another barangay", async () => {
    mocks.profile = {
      role_type: "SK_Treasurer",
      approval_status: "approved",
      barangay: "Bagong Sikat, Agoncillo",
    };

    const { status } = await callGet();

    expect(status).toBe(403);
    expect(mocks.signedUrlRequests).toHaveLength(0);
  });

  it("returns 500 when the received-fund owner lookup fails", async () => {
    mocks.receivedFundError = { code: "XX000" };

    const { status } = await callGet();

    expect(status).toBe(500);
    expect(mocks.signedUrlRequests).toHaveLength(0);
  });

  it("does not allow deleting a received-fund supporting document", async () => {
    const { status } = await callDelete();

    expect(status).toBe(403);
    expect(mocks.removals).toHaveLength(0);
  });
});

describe("GET /api/documents/[id] procurement document access", () => {
  beforeEach(() => {
    mocks.currentUser = { id: "chair-1" };
    mocks.profile = {
      role_type: "SK_Chairperson",
      approval_status: "approved",
      barangay: "Adia",
    };
    mocks.document = {
      id: DOCUMENT_ID,
      uploaded_by: "chair-1",
      storage_path: "chair-1/procurement.pdf",
      document_kind: "procurement_support",
      project_id: null,
      received_fund_id: null,
      procurement_method_id: "method-1",
    };
    mocks.procurementMethod = {
      id: "method-1",
      barangay: "Adia, Agoncillo",
    };
  });

  it("lets the approved same-barangay Chairperson open a procurement document", async () => {
    const { status, location } = await callGet();

    expect(status).toBe(307);
    expect(location).toBe(mocks.signedUrl);
    expect(mocks.signedUrlRequests).toEqual(["chair-1/procurement.pdf"]);
  });

  it.each([
    ["SK_Treasurer", "approved", "Adia"],
    ["COA", "approved", null],
    ["Admin", "approved", null],
    ["SK_Federation", "approved", null],
  ])(
    "allows approved oversight or same-barangay role %s",
    async (role, approval, barangay) => {
      mocks.profile = {
        role_type: role,
        approval_status: approval,
        barangay,
      };

      const { status } = await callGet();
      expect(status).toBe(307);
    },
  );

  it.each([
    ["SK_Treasurer", "approved", "Bagong Sikat, Agoncillo"],
    ["SK_Chairperson", "approved", "Bagong Sikat, Agoncillo"],
    ["SK_Chairperson", "pending", "Adia, Agoncillo"],
    ["Vendor", "approved", "Adia, Agoncillo"],
    ["BMO", "approved", "Adia, Agoncillo"],
  ])(
    "rejects other-barangay, unapproved, or unauthorized role %s (%s, %s)",
    async (role, approval, barangay) => {
      mocks.profile = {
        role_type: role,
        approval_status: approval,
        barangay,
      };

      const { status } = await callGet();

      expect(status).toBe(403);
      expect(mocks.signedUrlRequests).toHaveLength(0);
    },
  );

  it("checks the owner of the document's own procurement record", async () => {
    mocks.document = {
      ...(mocks.document ?? {}),
      procurement_method_id: "method-2",
      procurement_document_type: "dti_registration",
    };
    mocks.procurementMethod = {
      id: "method-2",
      barangay: "Adia, Agoncillo",
    };

    const { status } = await callGet();

    expect(status).toBe(307);
    expect(mocks.procurementMethodLookups).toEqual(["method-2"]);
  });

  it("rejects a typed supplier document that has no exact purchase record link", async () => {
    mocks.document = {
      ...(mocks.document ?? {}),
      procurement_method_id: null,
      procurement_document_type: "cor",
    };
    mocks.procurementMethod = null;

    const { status } = await callGet();

    expect(status).toBe(403);
    expect(mocks.signedUrlRequests).toHaveLength(0);
  });

  it("returns 500 when the procurement-method owner lookup fails", async () => {
    mocks.procurementMethodError = { code: "XX000" };

    const { status } = await callGet();

    expect(status).toBe(500);
    expect(mocks.signedUrlRequests).toHaveLength(0);
  });

  it("does not allow deleting a procurement supporting document", async () => {
    const { status } = await callDelete();

    expect(status).toBe(403);
    expect(mocks.removals).toHaveLength(0);
  });
});

describe("GET /api/documents/[id] budget and allocation evidence access", () => {
  it("lets the approved Chairperson of the ABYIP barangay open budget evidence", async () => {
    mocks.currentUser = { id: "chair-1" };
    mocks.profile = {
      role_type: "SK_Chairperson",
      approval_status: "approved",
      barangay: "Adia, Agoncillo",
    };
    mocks.document = {
      id: DOCUMENT_ID,
      uploaded_by: "chair-1",
      storage_path: "chair-1/abyip.pdf",
      document_kind: "abyip_budget_support",
      project_id: null,
      abyip_ppa_id: "ppa-1",
      allocation_id: null,
    };
    mocks.abyipPpa = { id: "ppa-1", barangay: "Adia, Agoncillo" };

    const { status, location } = await callGet();

    expect(status).toBe(307);
    expect(location).toBe(mocks.signedUrl);
    expect(mocks.signedUrlRequests).toEqual(["chair-1/abyip.pdf"]);
  });

  it("lets the approved Treasurer of the allocation barangay open allocation evidence", async () => {
    mocks.currentUser = { id: "treasurer-1" };
    mocks.profile = {
      role_type: "SK_Treasurer",
      approval_status: "approved",
      barangay: "Adia",
    };
    mocks.document = {
      id: DOCUMENT_ID,
      uploaded_by: "treasurer-1",
      storage_path: "treasurer-1/allocation.pdf",
      document_kind: "allocation_support",
      project_id: null,
      abyip_ppa_id: null,
      allocation_id: "allocation-1",
    };
    mocks.allocation = { id: "allocation-1", barangay: "Adia, Agoncillo" };

    const { status, location } = await callGet();

    expect(status).toBe(307);
    expect(location).toBe(mocks.signedUrl);
    expect(mocks.signedUrlRequests).toEqual(["treasurer-1/allocation.pdf"]);
  });

  it.each([
    ["COA", "approved", null],
    ["Admin", "approved", null],
    ["SK_Federation", "approved", null],
    ["SK_Treasurer", "approved", "Adia"],
  ])(
    "allows approved oversight or same-barangay role %s for ABYIP evidence",
    async (role, approval, barangay) => {
      mocks.profile = {
        role_type: role,
        approval_status: approval,
        barangay,
      };
      mocks.document = {
        id: DOCUMENT_ID,
        uploaded_by: "chair-1",
        storage_path: "chair-1/abyip.pdf",
        document_kind: "abyip_budget_support",
        project_id: null,
        abyip_ppa_id: "ppa-1",
        allocation_id: null,
      };
      mocks.abyipPpa = { id: "ppa-1", barangay: "Adia, Agoncillo" };

      const { status } = await callGet();
      expect(status).toBe(307);
    },
  );

  it.each([
    ["SK_Chairperson", "approved", "Bagong Sikat, Agoncillo"],
    ["SK_Treasurer", "approved", "Bagong Sikat, Agoncillo"],
    ["SK_Chairperson", "pending", "Adia"],
    ["Vendor", "approved", "Adia"],
    ["BMO", "approved", "Adia"],
  ])(
    "rejects other-barangay, unapproved, or unauthorized role %s (%s, %s) for evidence",
    async (role, approval, barangay) => {
      mocks.profile = {
        role_type: role,
        approval_status: approval,
        barangay,
      };
      mocks.document = {
        id: DOCUMENT_ID,
        uploaded_by: "chair-1",
        storage_path: "chair-1/abyip.pdf",
        document_kind: "abyip_budget_support",
        project_id: null,
        abyip_ppa_id: "ppa-1",
        allocation_id: null,
      };
      mocks.abyipPpa = { id: "ppa-1", barangay: "Adia, Agoncillo" };

      const { status } = await callGet();
      expect(status).toBe(403);
      expect(mocks.signedUrlRequests).toHaveLength(0);
    },
  );

  it("rejects evidence when its parent record is missing or belongs to another barangay", async () => {
    mocks.currentUser = { id: "treasurer-1" };
    mocks.profile = {
      role_type: "SK_Treasurer",
      approval_status: "approved",
      barangay: "Adia",
    };
    mocks.document = {
      id: DOCUMENT_ID,
      uploaded_by: "treasurer-1",
      storage_path: "treasurer-1/allocation.pdf",
      document_kind: "allocation_support",
      project_id: null,
      abyip_ppa_id: null,
      allocation_id: "allocation-1",
    };
    mocks.allocation = null;
    expect((await callGet()).status).toBe(403);

    mocks.allocation = { id: "allocation-1", barangay: "Adia, Agoncillo" };
    mocks.allocationError = { code: "XX000" };
    expect((await callGet()).status).toBe(500);
    expect(mocks.signedUrlRequests).toHaveLength(0);
  });

  it("does not allow deleting a budget or allocation evidence document", async () => {
    mocks.document = {
      id: DOCUMENT_ID,
      uploaded_by: "chair-1",
      storage_path: "chair-1/abyip.pdf",
      document_kind: "abyip_budget_support",
      project_id: null,
      abyip_ppa_id: "ppa-1",
      allocation_id: null,
    };

    const { status } = await callDelete();
    expect(status).toBe(403);
    expect(mocks.removals).toHaveLength(0);
  });
});

describe("GET /api/documents/[id] COA audit review document access", () => {
  beforeEach(() => {
    mocks.currentUser = { id: "coa-1" };
    mocks.profile = {
      role_type: "COA",
      approval_status: "approved",
      barangay: null,
    };
    mocks.document = {
      id: DOCUMENT_ID,
      uploaded_by: "coa-1",
      storage_path: "coa-1/audit-note.pdf",
      document_kind: "coa_audit_support",
      project_id: null,
      received_fund_id: null,
      procurement_method_id: null,
      abyip_ppa_id: null,
      allocation_id: null,
      expense_audit_id: "audit-1",
      expense_id: "expense-1",
    };
    mocks.coaAuditReview = { id: "audit-1", expense_id: "expense-1" };
  });

  it("lets an approved COA reviewer open a linked audit review document", async () => {
    const { status, location } = await callGet();

    expect(status).toBe(307);
    expect(location).toBe(mocks.signedUrl);
    expect(mocks.signedUrlRequests).toEqual(["coa-1/audit-note.pdf"]);
  });

  it("lets an approved Admin open a linked audit review document", async () => {
    mocks.profile = {
      role_type: "Admin",
      approval_status: "approved",
      barangay: null,
    };

    const { status } = await callGet();

    expect(status).toBe(307);
  });

  it.each([
    ["SK_Chairperson", "approved", "Adia"],
    ["SK_Treasurer", "approved", "Adia"],
    ["SK_Federation", "approved", "Adia"],
    ["COA", "pending", null],
    ["Admin", "pending", null],
    ["Vendor", "approved", "Adia"],
  ])(
    "rejects unauthorized or unapproved role %s (%s, %s)",
    async (role, approval, barangay) => {
      mocks.profile = {
        role_type: role,
        approval_status: approval,
        barangay,
      };

      const { status } = await callGet();

      expect(status).toBe(403);
      expect(mocks.signedUrlRequests).toHaveLength(0);
    },
  );

  it("rejects a document tied to a missing or mismatched audit review", async () => {
    mocks.coaAuditReview = null;
    expect((await callGet()).status).toBe(403);
    expect(mocks.signedUrlRequests).toHaveLength(0);

    mocks.coaAuditReview = { id: "audit-1", expense_id: "expense-2" };
    expect((await callGet()).status).toBe(403);

    mocks.document = {
      ...mocks.document,
      expense_audit_id: null,
      expense_id: null,
    };
    expect((await callGet()).status).toBe(403);
    expect(mocks.signedUrlRequests).toHaveLength(0);
  });

  it("returns 500 when the audit review lookup fails", async () => {
    mocks.coaAuditReviewError = { code: "XX000" };

    const { status } = await callGet();

    expect(status).toBe(500);
    expect(mocks.signedUrlRequests).toHaveLength(0);
  });

  it("does not allow deleting a COA audit review document", async () => {
    const { status } = await callDelete();

    expect(status).toBe(403);
    expect(mocks.removals).toHaveLength(0);
  });
});

describe("GET /api/documents/[id] BAC recommendation document access", () => {
  beforeEach(() => {
    mocks.currentUser = { id: "chair-1" };
    mocks.profile = {
      role_type: "SK_Chairperson",
      approval_status: "approved",
      barangay: "Adia",
    };
    mocks.document = {
      id: DOCUMENT_ID,
      uploaded_by: "chair-1",
      storage_path: "chair-1/bac-recommendations/bid-1/file.pdf",
      document_kind: "bac_recommendation",
      project_id: 7,
    };
    mocks.bacRecommendation = {
      id: "recommendation-1",
      bid_id: "bid-1",
      project_id: 7,
      barangay: "Adia, Agoncillo",
    };
  });

  it("lets the approved same-barangay Chairperson open the signed recommendation", async () => {
    const { status, location } = await callGet();

    expect(status).toBe(307);
    expect(location).toBe(mocks.signedUrl);
    expect(mocks.signedUrlRequests).toEqual([
      "chair-1/bac-recommendations/bid-1/file.pdf",
    ]);
  });

  it.each([
    ["SK_Treasurer", "approved", "Adia"],
    ["COA", "approved", null],
    ["Admin", "approved", null],
    ["SK_Federation", "approved", null],
  ])(
    "allows approved oversight or same-barangay role %s",
    async (role, approval, barangay) => {
      mocks.profile = {
        role_type: role,
        approval_status: approval,
        barangay,
      };

      const { status } = await callGet();
      expect(status).toBe(307);
    },
  );

  it.each([
    ["SK_Treasurer", "approved", "Bagong Sikat, Agoncillo"],
    ["SK_Chairperson", "approved", "Bagong Sikat, Agoncillo"],
    ["SK_Chairperson", "pending", "Adia, Agoncillo"],
    ["Vendor", "approved", "Adia, Agoncillo"],
    ["BMO", "approved", "Adia, Agoncillo"],
  ])(
    "rejects other-barangay, unapproved, or unauthorized role %s (%s, %s)",
    async (role, approval, barangay) => {
      mocks.profile = {
        role_type: role,
        approval_status: approval,
        barangay,
      };

      const { status } = await callGet();

      expect(status).toBe(403);
      expect(mocks.signedUrlRequests).toHaveLength(0);
    },
  );

  it("rejects a BAC recommendation document without its exact record link", async () => {
    mocks.bacRecommendation = null;

    const { status } = await callGet();

    expect(status).toBe(403);
    expect(mocks.signedUrlRequests).toHaveLength(0);
  });

  it("returns 500 when the BAC recommendation lookup fails", async () => {
    mocks.bacRecommendationError = { code: "XX000" };

    const { status } = await callGet();

    expect(status).toBe(500);
    expect(mocks.signedUrlRequests).toHaveLength(0);
  });

  it("does not allow deleting a BAC recommendation document", async () => {
    const { status } = await callDelete();

    expect(status).toBe(403);
    expect(mocks.removals).toHaveLength(0);
  });
});

describe("DELETE /api/documents/[id] unfiled decision cleanup", () => {
  it("removes an unfiled decision file uploaded by the caller", async () => {
    const { status, body } = await callDelete();

    expect(status).toBe(200);
    expect(body.data).toEqual({ id: DOCUMENT_ID });
    expect(mocks.removals).toEqual(["chair-1/minutes.pdf"]);
    expect(mocks.deletes).toEqual([DOCUMENT_ID]);
  });

  it("rejects another user's document", async () => {
    mocks.document = { ...mocks.document, uploaded_by: "other-user" };

    const { status } = await callDelete();

    expect(status).toBe(403);
    expect(mocks.removals).toHaveLength(0);
  });

  it("refuses to remove a document already linked to a saved decision", async () => {
    mocks.minutesLink = { id: "decision-1" };

    const { status, body } = await callDelete();

    expect(status).toBe(409);
    expect(body.error).toContain("already linked");
    expect(mocks.removals).toHaveLength(0);
  });

  it("refuses to remove non-decision documents", async () => {
    mocks.document = { ...mocks.document, document_kind: "receipt" };

    const { status } = await callDelete();

    expect(status).toBe(403);
    expect(mocks.removals).toHaveLength(0);
  });

  it("returns 404 for a missing document", async () => {
    mocks.document = null;

    const { status } = await callDelete();

    expect(status).toBe(404);
  });
});

describe("GET /api/documents/[id] generated report archive access", () => {
  beforeEach(() => {
    mocks.currentUser = { id: "treasurer-1" };
    mocks.profile = {
      role_type: "SK_Treasurer",
      approval_status: "approved",
      barangay: "Adia",
    };
    mocks.document = {
      id: DOCUMENT_ID,
      uploaded_by: "treasurer-1",
      storage_path: "treasurer-1/generated-report.pdf",
      document_kind: "generated_report",
      project_id: null,
      received_fund_id: null,
      procurement_method_id: null,
      abyip_ppa_id: null,
      allocation_id: null,
      expense_audit_id: null,
      expense_id: null,
    };
    mocks.reportArchive = {
      id: "archive-1",
      barangay: "Adia, Agoncillo",
    };
  });

  it("lets the approved same-barangay uploader open the archived PDF", async () => {
    const { status, location } = await callGet();

    expect(status).toBe(307);
    expect(location).toBe(mocks.signedUrl);
    expect(mocks.signedUrlRequests).toEqual(["treasurer-1/generated-report.pdf"]);
  });

  it.each([
    ["SK_Chairperson", "approved", "Adia"],
    ["COA", "approved", null],
    ["Admin", "approved", null],
    ["SK_Federation", "approved", null],
  ])(
    "allows approved oversight or same-barangay role %s",
    async (role, approval, barangay) => {
      mocks.profile = {
        role_type: role,
        approval_status: approval,
        barangay,
      };

      const { status } = await callGet();
      expect(status).toBe(307);
    },
  );

  it.each([
    ["SK_Treasurer", "approved", "Bagong Sikat, Agoncillo"],
    ["SK_Chairperson", "approved", "Bagong Sikat, Agoncillo"],
    ["SK_Treasurer", "pending", "Adia, Agoncillo"],
    ["Vendor", "approved", "Adia, Agoncillo"],
    ["BMO", "approved", "Adia, Agoncillo"],
  ])(
    "rejects other-barangay, unapproved, or unauthorized role %s (%s, %s)",
    async (role, approval, barangay) => {
      mocks.profile = {
        role_type: role,
        approval_status: approval,
        barangay,
      };

      const { status } = await callGet();

      expect(status).toBe(403);
      expect(mocks.signedUrlRequests).toHaveLength(0);
    },
  );

  it("rejects a report file without its archive metadata link", async () => {
    mocks.reportArchive = null;

    const { status } = await callGet();

    expect(status).toBe(403);
    expect(mocks.signedUrlRequests).toHaveLength(0);
  });

  it("returns 500 when the archive owner lookup fails", async () => {
    mocks.reportArchiveError = { code: "XX000" };

    const { status } = await callGet();

    expect(status).toBe(500);
    expect(mocks.signedUrlRequests).toHaveLength(0);
  });

  it("does not allow deleting an archived generated report", async () => {
    const { status } = await callDelete();

    expect(status).toBe(403);
    expect(mocks.removals).toHaveLength(0);
  });
});

describe("GET /api/documents/[id] Annual Budget document access", () => {
  beforeEach(() => {
    mocks.currentUser = { id: "treasurer-1" };
    mocks.profile = {
      role_type: "SK_Treasurer",
      approval_status: "approved",
      barangay: "Adia",
    };
    mocks.document = {
      id: DOCUMENT_ID,
      uploaded_by: "treasurer-1",
      storage_path: "treasurer-1/annual-budget.pdf",
      document_kind: "annual_budget_support",
      project_id: null,
      received_fund_id: null,
      procurement_method_id: null,
      abyip_ppa_id: null,
      allocation_id: null,
      expense_audit_id: null,
      annual_budget_id: "budget-1",
    };
    mocks.annualBudget = {
      id: "budget-1",
      barangay: "Adia, Agoncillo",
    };
  });

  it("lets an approved same-barangay Treasurer open the supporting document", async () => {
    const { status, location } = await callGet();

    expect(status).toBe(307);
    expect(location).toBe(mocks.signedUrl);
    expect(mocks.signedUrlRequests).toEqual(["treasurer-1/annual-budget.pdf"]);
  });

  it.each([
    ["SK_Chairperson", "approved", "Adia"],
    ["COA", "approved", null],
    ["Admin", "approved", null],
    ["SK_Federation", "approved", null],
  ])(
    "allows approved oversight or same-barangay role %s",
    async (role, approval, barangay) => {
      mocks.profile = {
        role_type: role,
        approval_status: approval,
        barangay,
      };

      const { status } = await callGet();
      expect(status).toBe(307);
    },
  );

  it.each([
    ["SK_Treasurer", "approved", "Bagong Sikat, Agoncillo"],
    ["SK_Chairperson", "approved", "Bagong Sikat, Agoncillo"],
    ["SK_Treasurer", "pending", "Adia, Agoncillo"],
    ["Vendor", "approved", "Adia, Agoncillo"],
    ["BMO", "approved", "Adia, Agoncillo"],
  ])(
    "rejects other-barangay, unapproved, or unauthorized role %s (%s, %s)",
    async (role, approval, barangay) => {
      mocks.profile = {
        role_type: role,
        approval_status: approval,
        barangay,
      };

      const { status } = await callGet();

      expect(status).toBe(403);
      expect(mocks.signedUrlRequests).toHaveLength(0);
    },
  );

  it("rejects a budget file without its budget metadata link", async () => {
    mocks.annualBudget = null;

    const { status } = await callGet();

    expect(status).toBe(403);
    expect(mocks.signedUrlRequests).toHaveLength(0);
  });

  it("returns 500 when the Annual Budget owner lookup fails", async () => {
    mocks.annualBudgetError = { code: "XX000" };

    const { status } = await callGet();

    expect(status).toBe(500);
    expect(mocks.signedUrlRequests).toHaveLength(0);
  });

  it("does not allow deleting an Annual Budget supporting document", async () => {
    const { status } = await callDelete();

    expect(status).toBe(403);
    expect(mocks.removals).toHaveLength(0);
  });
});
