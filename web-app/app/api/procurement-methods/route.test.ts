import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;

const BID_ID = "11111111-1111-4111-8111-111111111111";
const AWARD_ID = "22222222-2222-4222-8222-222222222222";
const METHOD_ID = "44444444-4444-4444-8444-444444444444";

const state = vi.hoisted(() => ({
  currentUser: { id: "chair-1" } as { id: string } | null,
  authError: null as { message?: string } | null,
  profile: null as Row | null,
  profileError: null as { code?: string } | null,
  projects: [] as Row[],
  bids: [] as Row[],
  awards: [] as Row[],
  methods: [] as Row[],
  documents: [] as Row[],
  dbErrors: {} as Record<string, { code?: string; message?: string } | null>,
  uploadErrorAt: -1,
  uploads: [] as { bucket: string; path: string; bytes: number }[],
  removals: [] as string[],
  removeError: null as { message: string } | null,
  rpcError: null as { code?: string; message?: string } | null,
  rpcCalls: [] as { name: string; params: Row }[],
  bucketExists: true,
}));

vi.mock("@supabase/supabase-js", () => {
  const makeBuilder = (table: string) => {
    const filters: Row = {};

    const rowsFor = () => {
      if (table === "projects") return state.projects;
      if (table === "bids") return state.bids;
      if (table === "awards") return state.awards;
      if (table === "procurement_methods") return state.methods;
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
        Object.entries(filters).every(([key, value]) =>
          Array.isArray(value)
            ? value.some((item) => String(row[key]) === String(item))
            : String(row[key]) === String(value),
        ),
      );
      return { data: rows, error: null };
    };

    const builder: Record<string, unknown> = {
      select: () => builder,
      eq: (column: string, value: unknown) => {
        filters[column] = value;
        return builder;
      },
      in: (column: string, values: unknown[]) => {
        filters[column] = values;
        return builder;
      },
      order: () => builder,
      maybeSingle: async () => {
        const result = resolve();
        if (result.error) return { data: null, error: result.error };
        if (table === "profiles") return { data: result.data, error: null };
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
      const paths = (params.p_storage_paths as string[]) ?? [];
      return {
        data: {
          procurement_method: {
            id: METHOD_ID,
            project_id: params.p_project_id,
            barangay: params.p_barangay,
            bid_id: params.p_bid_id,
            award_id: params.p_award_id,
            activity_type: params.p_activity_type ?? null,
            method_description: params.p_method_description,
            recorded_by: params.p_recorded_by,
            recorded_at: "2026-12-16T09:00:00.000Z",
          },
          documents: paths.map((_, index) => ({
            id: `doc-${index + 1}`,
            procurement_method_id: METHOD_ID,
            procurement_document_type:
              (params.p_document_types as (string | null)[])[index] ?? null,
            document_kind: "procurement_support",
            file_name: (params.p_file_names as string[])[index],
            mime_type: (params.p_mime_types as string[])[index],
            size_bytes: (params.p_size_bytes as number[])[index],
            sha256: (params.p_sha256 as string[])[index],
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

import {
  GET,
  POST,
} from "@/app/api/procurement-methods/route";

function docFile(
  contents: BlobPart[] = ["supporting document bytes"],
  name = "procurement.pdf",
  type = "application/pdf",
) {
  return new File(contents, name, { type });
}

function methodForm(
  overrides: Record<string, string> = {},
  files: File[] = [],
  documentTypes?: string[],
) {
  const form = new FormData();
  const fields: Record<string, string> = {
    project_id: "7",
    method_description: "Small value procurement",
    ...overrides,
  };
  for (const [key, value] of Object.entries(fields)) {
    if (value !== "") form.append(key, value);
  }
  files.forEach((file, index) => {
    form.append("files", file);
    if (documentTypes) form.append("document_types", documentTypes[index] ?? "");
  });
  return form;
}

const directAcquisitionFiles = () => [
  docFile(["permit"], "business-permit.pdf"),
  docFile(["dti"], "dti-registration.pdf"),
  docFile(["cor"], "certificate-of-registration.pdf"),
];

const directAcquisitionTypes = [
  "business_permit",
  "dti_registration",
  "cor",
];

async function callPost(form: FormData) {
  const response = await POST(
    new NextRequest("http://localhost/api/procurement-methods", {
      method: "POST",
      body: form,
    }),
  );
  return { status: response.status, body: await response.json() };
}

async function callGet(projectId = "7") {
  const response = await GET(
    new NextRequest(
      `http://localhost/api/procurement-methods?project_id=${projectId}`,
    ),
  );
  return { status: response.status, body: await response.json() };
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");

  state.currentUser = { id: "chair-1" };
  state.authError = null;
  state.profile = {
    role_type: "SK_Chairperson",
    approval_status: "approved",
    barangay: "Adia",
  };
  state.profileError = null;
  state.projects = [
    {
      id: 7,
      name: "Youth Training",
      status: "Approved",
      barangay: "Adia",
      location: "Adia",
    },
  ];
  state.bids = [
    {
      id: BID_ID,
      project_id: 7,
      vendor_name: "Vendor One",
      amount_php: 1000,
      status: "pending",
      submitted_on: "2026-12-01",
    },
  ];
  state.awards = [
    {
      id: AWARD_ID,
      project_id: 7,
      blockchain_tx_hash: `0x${"a".repeat(64)}`,
      amount: 1000,
      purpose: "Award",
      created_at: "2026-12-02T00:00:00.000Z",
    },
  ];
  state.methods = [];
  state.documents = [];
  state.dbErrors = {};
  state.uploadErrorAt = -1;
  state.uploads = [];
  state.removals = [];
  state.removeError = null;
  state.rpcError = null;
  state.rpcCalls = [];
  state.bucketExists = true;
});

describe("POST /api/procurement-methods authorization", () => {
  it("requires a session", async () => {
    state.currentUser = null;
    const { status, body } = await callPost(methodForm());
    expect(status).toBe(401);
    expect(body.error).toContain("Unauthenticated");
  });

  it("rejects non-Chairperson roles", async () => {
    state.profile = {
      role_type: "SK_Treasurer",
      approval_status: "approved",
      barangay: "Adia",
    };
    const { status, body } = await callPost(methodForm());
    expect(status).toBe(403);
    expect(body.error).toContain("Only an approved SK Chairperson");
    expect(state.rpcCalls).toHaveLength(0);
  });

  it("rejects an unapproved Chairperson", async () => {
    state.profile = {
      role_type: "SK_Chairperson",
      approval_status: "pending",
      barangay: "Adia",
    };
    const { status, body } = await callPost(methodForm());
    expect(status).toBe(403);
    expect(body.error).toContain("approved profile");
  });

  it("rejects a profile without a canonical barangay", async () => {
    state.profile = {
      role_type: "SK_Chairperson",
      approval_status: "approved",
      barangay: "Unknown Place",
    };
    const { status, body } = await callPost(methodForm());
    expect(status).toBe(403);
    expect(body.error).toContain("canonical barangay");
  });
});

describe("POST /api/procurement-methods validation and links", () => {
  it("rejects invalid input", async () => {
    const missing = await callPost(methodForm({ method_description: "  " }));
    expect(missing.status).toBe(400);
    expect(missing.body.error).toContain("description is required");

    const badProject = await callPost(methodForm({ project_id: "abc" }));
    expect(badProject.status).toBe(400);
    expect(badProject.body.error).toContain("project reference");
  });

  it("returns 404 for a missing project and 403 for another barangay", async () => {
    state.projects = [];
    const missing = await callPost(methodForm());
    expect(missing.status).toBe(404);

    state.projects = [
      {
        id: 7,
        name: "Youth Training",
        status: "Approved",
        barangay: "Bagong Sikat",
        location: "Bagong Sikat",
      },
    ];
    const cross = await callPost(methodForm());
    expect(cross.status).toBe(403);
    expect(cross.body.error).toContain("own barangay");
  });

  it("rejects an unknown bid, a bid from another project, and an award from another project", async () => {
    state.bids = [];
    const unknownBid = await callPost(methodForm({ bid_id: BID_ID }));
    expect(unknownBid.status).toBe(400);
    expect(unknownBid.body.error).toContain("bid was not found");

    state.bids = [
      { id: BID_ID, project_id: 99, vendor_name: "Vendor One" },
    ];
    const wrongBid = await callPost(methodForm({ bid_id: BID_ID }));
    expect(wrongBid.status).toBe(400);
    expect(wrongBid.body.error).toContain("does not belong to this project");

    state.awards = [
      { id: AWARD_ID, project_id: 99, blockchain_tx_hash: "0xabc" },
    ];
    const wrongAward = await callPost(methodForm({ award_id: AWARD_ID }));
    expect(wrongAward.status).toBe(400);
    expect(wrongAward.body.error).toContain("does not belong to this project");
  });

  it("adds a second separate record for a project that already has one", async () => {
    state.methods = [
      { id: METHOD_ID, project_id: 7, method_description: "First method" },
    ];
    const { status, body } = await callPost(
      methodForm({ method_description: "Second method" }),
    );
    expect(status).toBe(201);
    expect(body.data.method_description).toBe("Second method");
    expect(state.rpcCalls).toHaveLength(1);
    expect(state.rpcCalls[0].name).toBe("record_procurement_method");
    expect(state.methods).toHaveLength(1);
  });
});

describe("POST /api/procurement-methods recording and documents", () => {
  it("records a non-bidding method with no supporting documents", async () => {
    const { status, body } = await callPost(methodForm());
    expect(status).toBe(201);
    expect(body.data).toMatchObject({
      id: METHOD_ID,
      project_id: 7,
      method_description: "Small value procurement",
      bid_id: null,
      award_id: null,
      documents: [],
    });
    expect(state.uploads).toHaveLength(0);
    expect(state.rpcCalls).toHaveLength(1);
    expect(state.rpcCalls[0].name).toBe("record_procurement_method");
    expect(state.rpcCalls[0].params).toMatchObject({
      p_barangay: "Adia, Agoncillo",
      p_project_id: 7,
      p_bid_id: null,
      p_award_id: null,
      p_activity_type: null,
      p_recorded_by: "chair-1",
      p_storage_paths: [],
      p_document_types: [],
    });
  });

  it("requires all three supplier documents for a Direct Acquisition — Purchase of Goods record before uploading", async () => {
    const missingAll = await callPost(
      methodForm({ activity_type: "direct_acquisition_goods" }),
    );
    expect(missingAll.status).toBe(400);
    expect(missingAll.body.error).toContain("Business Permit");
    expect(missingAll.body.error).toContain("DTI Registration");
    expect(missingAll.body.error).toContain("Certificate of Registration (COR)");
    expect(state.uploads).toHaveLength(0);
    expect(state.rpcCalls).toHaveLength(0);

    const missingOne = await callPost(
      methodForm(
        { activity_type: "direct_acquisition_goods" },
        directAcquisitionFiles().slice(0, 2),
        directAcquisitionTypes.slice(0, 2),
      ),
    );
    expect(missingOne.status).toBe(400);
    expect(missingOne.body.error).toContain(
      "Certificate of Registration (COR) missing",
    );
    expect(state.uploads).toHaveLength(0);
    expect(state.rpcCalls).toHaveLength(0);
  });

  it("saves the three typed supplier documents with the exact purchase and allows extra generic support", async () => {
    const { status, body } = await callPost(
      methodForm(
        { activity_type: "direct_acquisition_goods" },
        [
          ...directAcquisitionFiles(),
          docFile(["quotation"], "quotation.pdf"),
        ],
        [...directAcquisitionTypes, ""],
      ),
    );

    expect(status).toBe(201);
    expect(body.data.activity_type).toBe("direct_acquisition_goods");
    expect(body.data.documents).toHaveLength(4);
    expect(
      body.data.documents.map(
        (document: Row) => document.procurement_document_type,
      ),
    ).toEqual(["business_permit", "dti_registration", "cor", null]);
    expect(state.uploads).toHaveLength(4);
    expect(state.rpcCalls).toHaveLength(1);
    expect(state.rpcCalls[0].params).toMatchObject({
      p_activity_type: "direct_acquisition_goods",
      p_document_types: ["business_permit", "dti_registration", "cor", null],
    });
  });

  it("rejects invalid, duplicate, mismatched, or non-direct supplier document types before uploading", async () => {
    const files = directAcquisitionFiles();

    const invalid = await callPost(
      methodForm(
        { activity_type: "direct_acquisition_goods" },
        files,
        ["business_permit", "philgeps", "cor"],
      ),
    );
    expect(invalid.status).toBe(400);
    expect(invalid.body.error).toContain("document type is not valid");

    const duplicate = await callPost(
      methodForm(
        { activity_type: "direct_acquisition_goods" },
        files,
        ["business_permit", "business_permit", "cor"],
      ),
    );
    expect(duplicate.status).toBe(400);
    expect(duplicate.body.error).toContain("only one Business Permit");

    const mismatchedForm = methodForm(
      { activity_type: "direct_acquisition_goods" },
      files,
      directAcquisitionTypes,
    );
    mismatchedForm.delete("document_types");
    mismatchedForm.append("document_types", "business_permit");
    const mismatched = await callPost(mismatchedForm);
    expect(mismatched.status).toBe(400);
    expect(mismatched.body.error).toContain("must match the attached files");

    const nonDirect = await callPost(
      methodForm({ method_description: "Public bidding" }, [files[0]], [
        "business_permit",
      ]),
    );
    expect(nonDirect.status).toBe(400);
    expect(nonDirect.body.error).toContain(
      "only to Direct Acquisition — Purchase of Goods",
    );

    expect(state.uploads).toHaveLength(0);
    expect(state.rpcCalls).toHaveLength(0);
  });

  it("cleans up all three uploaded supplier files when the save fails", async () => {
    state.rpcError = { message: "PROCUREMENT_METHOD_REQUIRED_DOCUMENTS_MISSING" };
    const { status, body } = await callPost(
      methodForm(
        { activity_type: "direct_acquisition_goods" },
        directAcquisitionFiles(),
        directAcquisitionTypes,
      ),
    );

    expect(status).toBe(400);
    expect(body.error).toContain("Business Permit, DTI Registration");
    expect(body.cleanup).toBe("completed");
    expect(state.removals).toEqual(
      state.uploads.map((upload) => upload.path),
    );
  });

  it("records a bidding-linked method with multiple private supporting documents", async () => {
    const { status, body } = await callPost(
      methodForm({ method_description: "Public bidding", bid_id: BID_ID, award_id: AWARD_ID }, [
        docFile(["first"], "notice.pdf", "application/pdf"),
        docFile(["second"], "award.png", "image/png"),
      ]),
    );

    expect(status).toBe(201);
    expect(body.data.documents).toHaveLength(2);
    expect(state.uploads).toHaveLength(2);
    expect(state.uploads[0].bucket).toBe("receipts");
    expect(state.uploads[0].path).toMatch(/^chair-1\/[0-9a-f-]+-notice\.pdf$/);
    expect(state.uploads[1].path).toMatch(/^chair-1\/[0-9a-f-]+-award\.png$/);

    const params = state.rpcCalls[0].params;
    expect(params.p_bid_id).toBe(BID_ID);
    expect(params.p_award_id).toBe(AWARD_ID);
    expect(params.p_storage_paths).toEqual(
      state.uploads.map((upload) => upload.path),
    );
    expect(params.p_file_names).toEqual(["notice.pdf", "award.png"]);
    expect(params.p_mime_types).toEqual(["application/pdf", "image/png"]);
    expect(params.p_sha256).toEqual([
      expect.stringMatching(/^[a-f0-9]{64}$/),
      expect.stringMatching(/^[a-f0-9]{64}$/),
    ]);
  });

  it("rejects an unsupported file before uploading anything", async () => {
    const { status, body } = await callPost(
      methodForm({}, [docFile(["hello"], "notes.txt", "text/plain")]),
    );
    expect(status).toBe(400);
    expect(body.error).toContain("PDF, JPEG, PNG, or WebP");
    expect(state.uploads).toHaveLength(0);
    expect(state.rpcCalls).toHaveLength(0);
  });

  it("cleans up earlier uploads when a later upload fails and does not call the RPC", async () => {
    state.uploadErrorAt = 1;
    const { status, body } = await callPost(
      methodForm({}, [
        docFile(["first"], "first.pdf"),
        docFile(["second"], "second.pdf"),
      ]),
    );
    expect(status).toBe(500);
    expect(body.error).toContain("No record was saved");
    expect(state.rpcCalls).toHaveLength(0);
    expect(state.removals).toEqual([state.uploads[0].path]);
  });

  it("removes uploaded files and returns a clear error when the save fails", async () => {
    state.rpcError = { code: "XX000" };
    const { status, body } = await callPost(
      methodForm({}, [docFile()]),
    );
    expect(status).toBe(500);
    expect(body.error).toContain("Failed to save");
    expect(body.cleanup).toBe("completed");
    expect(state.removals).toEqual([state.uploads[0].path]);
  });

  it("reports a cleanup failure instead of hiding the uploaded file", async () => {
    state.rpcError = { message: "PROCUREMENT_METHOD_BID_PROJECT_MISMATCH" };
    state.removeError = { message: "storage unavailable" };
    const { status, body } = await callPost(
      methodForm({}, [docFile()]),
    );
    expect(status).toBe(500);
    expect(body.cleanup).toBe("failed");
    expect(body.error).toContain("could not be cleaned up");
  });
});

describe("GET /api/procurement-methods access and display", () => {
  it("requires a session and an approved viewer role", async () => {
    state.currentUser = null;
    expect((await callGet()).status).toBe(401);

    state.currentUser = { id: "chair-1" };
    state.profile = {
      role_type: "Vendor",
      approval_status: "approved",
      barangay: "Adia",
    };
    const vendor = await callGet();
    expect(vendor.status).toBe(403);
    expect(vendor.body.error).toContain("may not view");
  });

  it("blocks another barangay's SK official", async () => {
    state.profile = {
      role_type: "SK_Chairperson",
      approval_status: "approved",
      barangay: "Bagong Sikat, Agoncillo",
    };
    const { status, body } = await callGet();
    expect(status).toBe(403);
    expect(body.error).toContain("different barangay");
  });

  it("lets oversight roles view a project in any barangay and returns method with documents and link options", async () => {
    state.profile = {
      role_type: "COA",
      approval_status: "approved",
      barangay: "Other",
    };
    state.methods = [
      {
        id: METHOD_ID,
        project_id: 7,
        barangay: "Adia",
        bid_id: BID_ID,
        award_id: AWARD_ID,
        method_description: "Public bidding",
        recorded_at: "2026-12-16T09:00:00.000Z",
      },
    ];
    state.documents = [
      {
        id: "doc-1",
        procurement_method_id: METHOD_ID,
        file_name: "notice.pdf",
        mime_type: "application/pdf",
        size_bytes: 10,
        sha256: "a".repeat(64),
        created_at: "2026-12-16T09:00:00.000Z",
      },
    ];

    const { status, body } = await callGet();
    expect(status).toBe(200);
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({
      id: METHOD_ID,
      method_description: "Public bidding",
      bid_id: BID_ID,
      award_id: AWARD_ID,
    });
    expect(body.data[0].documents).toHaveLength(1);
    expect(body.options.bids).toHaveLength(1);
    expect(body.options.awards).toHaveLength(1);
  });

  it("returns multiple records for a project with each record's own documents", async () => {
    const secondMethodId = "55555555-5555-4555-8555-555555555555";
    state.methods = [
      {
        id: METHOD_ID,
        project_id: 7,
        barangay: "Adia",
        method_description: "Small value procurement",
        recorded_at: "2026-12-16T09:00:00.000Z",
      },
      {
        id: secondMethodId,
        project_id: 7,
        barangay: "Adia",
        method_description: "Direct contracting",
        recorded_at: "2026-12-17T09:00:00.000Z",
      },
    ];
    state.documents = [
      {
        id: "doc-1",
        procurement_method_id: METHOD_ID,
        procurement_document_type: "business_permit",
        file_name: "first.pdf",
      },
      {
        id: "doc-2",
        procurement_method_id: secondMethodId,
        procurement_document_type: "business_permit",
        file_name: "second.pdf",
      },
      {
        id: "doc-3",
        procurement_method_id: METHOD_ID,
        procurement_document_type: "cor",
        file_name: "first-cor.pdf",
      },
    ];

    const { status, body } = await callGet();
    expect(status).toBe(200);
    expect(body.data).toHaveLength(2);
    expect(body.data[0]).toMatchObject({ id: METHOD_ID });
    expect(body.data[0].documents.map((doc: Row) => doc.id)).toEqual([
      "doc-1",
      "doc-3",
    ]);
    expect(
      body.data[0].documents.map(
        (doc: Row) => doc.procurement_document_type,
      ),
    ).toEqual(["business_permit", "cor"]);
    expect(body.data[1]).toMatchObject({ id: secondMethodId });
    expect(body.data[1].documents.map((doc: Row) => doc.id)).toEqual([
      "doc-2",
    ]);
  });

  it("returns an empty list when no method is recorded and validates project references", async () => {
    const none = await callGet();
    expect(none.status).toBe(200);
    expect(none.body.data).toEqual([]);

    const invalid = await callGet("abc");
    expect(invalid.status).toBe(400);

    state.projects = [];
    const missing = await callGet();
    expect(missing.status).toBe(404);
  });
});
