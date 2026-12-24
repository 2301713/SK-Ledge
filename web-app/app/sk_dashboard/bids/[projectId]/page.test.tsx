// @vitest-environment jsdom

import { Suspense } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import {
  createSupabaseMockState,
  type SupabaseMockState,
} from "@/test-utils/supabaseMock";

const mockRef = vi.hoisted(() => ({
  state: null as unknown as SupabaseMockState,
  nav: { push: vi.fn(), replace: vi.fn() },
  address: "0x2222222222222222222222222222222222222222" as `0x${string}`,
  isAuthorizedOfficial: true,
  isAuthorizedForBarangay: true,
  writeContract: vi.fn(),
  resetWrite: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => mockRef.nav,
  usePathname: () => "/sk_dashboard/bids/7",
}));

vi.mock("wagmi", () => ({
  useAccount: () => ({ address: mockRef.address }),
  useReadContract: (config: { functionName?: string }) => {
    if (config.functionName === "isAuthorizedOfficial") {
      return { data: mockRef.isAuthorizedOfficial };
    }
    if (config.functionName === "isOfficialAuthorizedForBarangay") {
      return { data: mockRef.isAuthorizedForBarangay };
    }
    return { data: undefined };
  },
  useWriteContract: () => ({
    data: undefined,
    writeContract: mockRef.writeContract,
    isPending: false,
    error: null,
    reset: mockRef.resetWrite,
  }),
  useWaitForTransactionReceipt: () => ({ isSuccess: false, error: null }),
}));

vi.mock("@/lib/syncRecord", () => ({
  syncRecord: vi.fn(async () => ({ data: null })),
}));

vi.mock("@/components/dashboard/SideBar", () => ({ default: () => null }));

vi.mock("@/lib/supabase", async () => {
  const { buildSupabaseBrowserModule } = await import(
    "@/test-utils/supabaseBrowserMock"
  );
  return buildSupabaseBrowserModule(mockRef);
});

import BidsPage from "./page";

async function renderPage() {
  // `use(params)` suspends, so the first render is the Suspense fallback.
  await act(async () => {
    render(
      <Suspense fallback={<div>Loading project…</div>}>
        <BidsPage params={Promise.resolve({ projectId: "7" })} />
      </Suspense>,
    );
  });
}

beforeEach(() => {
  const state = createSupabaseMockState();
  mockRef.state = state;
  state.authUser = { id: "user-1" };
  state.rows.profiles = [
    {
      id: "user-1",
      username: "maria",
      full_name: "Maria Santos",
      role_type: "SK_Chairperson",
      barangay: "Adia",
      email: "maria@example.com",
      approval_status: "approved",
    },
  ];
  state.rows.projects = [
    {
      id: "7",
      name: "Barangay Sports Fest",
      location: "Adia",
      status: "Approved",
      award_tx_hash: null,
    },
  ];
  state.rows.bids = [
    {
      id: "bid-1",
      project_id: "7",
      vendor_id: "vendor-1",
      vendor_name: "ABC Trading",
      amount_php: 100000,
      timeline: "30 days",
      notes: null,
      proposal_path: null,
      proposal_url: null,
      status: "recommended",
      created_at: "2026-11-01T00:00:00.000Z",
    },
  ];
  state.rows.bid_bac_recommendations = [
    {
      id: "recommendation-1",
      bid_id: "bid-1",
      project_id: "7",
      barangay: "Adia, Agoncillo",
      bac_author_name: "Synthetic BAC Author",
      bac_author_role: "BAC Chairperson",
      recommendation_remarks: "External BAC summary",
      document_id: "document-1",
      recorded_by: "user-1",
      recorded_at: "2026-12-24T00:00:00.000Z",
    },
  ];
  state.rows.documents = [
    {
      id: "document-1",
      file_name: "bac-recommendation.pdf",
      mime_type: "application/pdf",
      size_bytes: 21,
    },
  ];

  mockRef.isAuthorizedOfficial = true;
  mockRef.isAuthorizedForBarangay = true;
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("SK bid award page guards", () => {
  it("redirects away from a project belonging to another barangay", async () => {
    mockRef.state.rows.projects[0].location = "Bagong Sikat, Agoncillo";

    await renderPage();

    await waitFor(() =>
      expect(mockRef.nav.replace).toHaveBeenCalledWith(
        "/sk_dashboard/projects",
      ),
    );
  });

  it("stays on a project in the official's own barangay", async () => {
    await renderPage();

    expect(
      await screen.findByText(/Bids for: Barangay Sports Fest/),
    ).toBeTruthy();
    expect(mockRef.nav.replace).not.toHaveBeenCalled();
  });

  it("writes the award with the canonical project barangay when both authorizations are present", async () => {
    await renderPage();

    fireEvent.click(
      await screen.findByRole("button", { name: /award winner/i }),
    );

    expect(mockRef.writeContract).toHaveBeenCalledTimes(1);
    expect(mockRef.writeContract).toHaveBeenCalledWith(
      expect.objectContaining({
        functionName: "addRecord",
        args: [
          "Adia, Agoncillo",
          BigInt(10000000),
          "Award: Barangay Sports Fest to ABC Trading",
          "Award",
        ],
      }),
    );
  });

  it("refuses to sign when the wallet is not authorized for the project barangay", async () => {
    mockRef.isAuthorizedForBarangay = false;

    await renderPage();

    fireEvent.click(
      await screen.findByRole("button", { name: /award winner/i }),
    );

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      "not authorized for Adia, Agoncillo",
    );
    expect(mockRef.writeContract).not.toHaveBeenCalled();
  });
});

describe("SK bid BAC recommendation page flow", () => {
  it("does not show Recommend or Decline actions to the Treasurer", async () => {
    mockRef.state.rows.profiles[0] = {
      ...mockRef.state.rows.profiles[0],
      role_type: "SK_Treasurer",
    };
    mockRef.state.rows.bids[0].status = "pending";
    mockRef.state.rows.bid_bac_recommendations = [];
    mockRef.state.rows.documents = [];

    await renderPage();

    expect(
      await screen.findByText(/Bid evaluation is handled by the BAC outside/),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /recommend/i }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: /decline/i })).toBeNull();
    expect(mockRef.writeContract).not.toHaveBeenCalled();
  });

  it("lets the Chairperson open the recording form and submit BAC attribution with a file", async () => {
    mockRef.state.rows.bids[0].status = "pending";
    mockRef.state.rows.bid_bac_recommendations = [];
    mockRef.state.rows.documents = [];
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 201,
      json: async () => ({ data: { recommendation: {}, bid: {} } }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    await renderPage();

    fireEvent.click(
      await screen.findByRole("button", {
        name: /record bac recommendation/i,
      }),
    );

    expect(
      await screen.findByRole("heading", { name: /record bac recommendation/i }),
    ).toBeTruthy();
    expect(
      screen.getAllByText(
        /does not verify the BAC's actions, signatures, or legal compliance/i,
      ).length,
    ).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText(/BAC author name/i), {
      target: { value: "Synthetic BAC Author" },
    });
    fireEvent.change(screen.getByLabelText(/BAC role or designation/i), {
      target: { value: "BAC Chairperson" },
    });
    fireEvent.change(screen.getByLabelText(/Recommendation summary/i), {
      target: { value: "External BAC recommendation summary" },
    });
    const file = new File(["signed recommendation"], "bac.pdf", {
      type: "application/pdf",
    });
    fireEvent.change(screen.getByLabelText(/Signed BAC recommendation file/i), {
      target: { files: [file] },
    });

    const saveButton = screen.getByRole("button", {
      name: /save bac recommendation/i,
    });
    fireEvent.submit(saveButton.closest("form")!);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/bids/bid-1/bac-recommendation",
      expect.objectContaining({ method: "POST" }),
    );
    const requestBody = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1]
      .body as FormData;
    expect(requestBody.get("bac_author_name")).toBe("Synthetic BAC Author");
    expect(requestBody.get("bac_author_role")).toBe("BAC Chairperson");
    expect(requestBody.get("recommendation_remarks")).toBe(
      "External BAC recommendation summary",
    );
    expect(requestBody.get("file")).toBe(file);

    expect(
      await screen.findByText(
        /BAC recommendation recorded for ABC Trading/,
      ),
    ).toBeTruthy();
  });

  it("blocks the award until a signed BAC recommendation is recorded", async () => {
    mockRef.state.rows.bids[0].status = "recommended";
    mockRef.state.rows.bid_bac_recommendations = [];
    mockRef.state.rows.documents = [];

    await renderPage();

    expect(
      await screen.findByText(/a signed BAC recommendation is not recorded yet/i),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /award winner/i }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: /record bac recommendation/i }),
    ).toBeTruthy();
    expect(
      screen.getByText(/SK-Ledge stores the document but does not verify its legal sufficiency/i),
    ).toBeTruthy();
    expect(mockRef.writeContract).not.toHaveBeenCalled();
  });

  it("shows the separate BAC attribution and uploaded file on a recorded bid", async () => {
    await renderPage();

    expect(
      await screen.findByText(/External BAC recommendation on record/),
    ).toBeTruthy();
    expect(
      screen.getByText(/BAC attribution: Synthetic BAC Author \(BAC Chairperson\)/),
    ).toBeTruthy();
    expect(
      screen.getByText(/Entered\/uploaded in SK-Ledge by the SK Chairperson/),
    ).toBeTruthy();
    expect(
      screen.getByText(/SK-Ledge stores the entered attribution/),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: /Open signed BAC recommendation/i }),
    ).toBeTruthy();
  });
});
