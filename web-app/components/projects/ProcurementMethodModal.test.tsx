// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import ProcurementMethodModal from "./ProcurementMethodModal";

const DIRECT_ACQUISITION_LABEL =
  "Direct Acquisition — Purchase of Goods";

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

let fetchMock: ReturnType<typeof vi.fn>;

function renderModal() {
  return render(
    <ProcurementMethodModal
      project={{ id: 7, name: "School Supplies Purchase", status: "Approved" }}
      roleType="SK_Chairperson"
      approvalStatus="approved"
      onClose={vi.fn()}
    />,
  );
}

function attachRequiredFiles() {
  fireEvent.change(screen.getByLabelText(/Business Permit \(required\)/i), {
    target: {
      files: [
        new File(["permit"], "business-permit.pdf", {
          type: "application/pdf",
        }),
      ],
    },
  });
  fireEvent.change(screen.getByLabelText(/DTI Registration \(required\)/i), {
    target: {
      files: [
        new File(["dti"], "dti-registration.pdf", {
          type: "application/pdf",
        }),
      ],
    },
  });
  fireEvent.change(
    screen.getByLabelText(/Certificate of Registration \(COR\) \(required\)/i),
    {
      target: {
        files: [
          new File(["cor"], "certificate-of-registration.pdf", {
            type: "application/pdf",
          }),
        ],
      },
    },
  );
}

beforeEach(() => {
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";

    if (url.startsWith("/api/procurement-methods") && method === "GET") {
      return jsonResponse({ data: [], options: { bids: [], awards: [] } });
    }

    if (url === "/api/procurement-methods" && method === "POST") {
      const form = init?.body as FormData;
      const files = form.getAll("files") as File[];
      const documentTypes = form.getAll("document_types") as string[];
      return jsonResponse(
        {
          data: {
            id: "method-1",
            project_id: 7,
            activity_type: form.get("activity_type") || null,
            method_description: form.get("method_description"),
            recorded_at: "2026-12-18T08:00:00.000Z",
            documents: files.map((file, index) => ({
              id: `doc-${index + 1}`,
              procurement_document_type: documentTypes[index] || null,
              file_name: file.name,
              size_bytes: file.size,
            })),
          },
        },
        201,
      );
    }

    return jsonResponse({ error: "Unexpected request." }, 500);
  });

  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("ProcurementMethodModal direct acquisition supplier documents", () => {
  it("shows the three required file fields and blocks an incomplete direct acquisition save", async () => {
    renderModal();

    fireEvent.change(
      await screen.findByLabelText(/Procurement Method \/ Description/i),
      { target: { value: "Direct Acquisition — Purchase of Goods" } },
    );

    fireEvent.click(
      screen.getByRole("combobox", { name: /Procurement Activity Type/i }),
    );
    fireEvent.click(
      screen.getByRole("option", { name: DIRECT_ACQUISITION_LABEL }),
    );

    expect(
      screen.getByLabelText(/Business Permit \(required\)/i),
    ).toBeTruthy();
    expect(
      screen.getByLabelText(/DTI Registration \(required\)/i),
    ).toBeTruthy();
    expect(
      screen.getByLabelText(
        /Certificate of Registration \(COR\) \(required\)/i,
      ),
    ).toBeTruthy();
    expect(screen.getAllByText("Not selected")).toHaveLength(3);

    fireEvent.click(
      screen.getByRole("button", { name: /Save Procurement Record/i }),
    );

    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      expect.stringContaining("Business Permit"),
    );
    expect(screen.getByRole("alert").textContent).toContain(
      "Certificate of Registration (COR) missing",
    );
    expect(
      fetchMock.mock.calls.filter(
        ([, init]) => (init as RequestInit | undefined)?.method === "POST",
      ),
    ).toHaveLength(0);
  });

  it("shows selected files and submits each supplier type with its own file", async () => {
    renderModal();

    fireEvent.change(
      await screen.findByLabelText(/Procurement Method \/ Description/i),
      { target: { value: "Purchase of school supplies" } },
    );
    fireEvent.click(
      screen.getByRole("combobox", { name: /Procurement Activity Type/i }),
    );
    fireEvent.click(
      screen.getByRole("option", { name: DIRECT_ACQUISITION_LABEL }),
    );

    attachRequiredFiles();
    expect(screen.getByText("Selected: business-permit.pdf")).toBeTruthy();
    expect(screen.getByText("Selected: dti-registration.pdf")).toBeTruthy();
    expect(
      screen.getByText("Selected: certificate-of-registration.pdf"),
    ).toBeTruthy();

    fireEvent.change(
      screen.getByLabelText(/Additional Supporting Documents \(optional\)/i),
      {
        target: {
          files: [
            new File(["quote"], "quotation.pdf", {
              type: "application/pdf",
            }),
          ],
        },
      },
    );

    fireEvent.click(
      screen.getByRole("button", { name: /Save Procurement Record/i }),
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const postCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        url === "/api/procurement-methods" &&
        (init as RequestInit | undefined)?.method === "POST",
    );
    expect(postCall).toBeTruthy();

    const form = (postCall?.[1] as RequestInit).body as FormData;
    expect(form.get("activity_type")).toBe("direct_acquisition_goods");
    expect(form.getAll("document_types")).toEqual([
      "business_permit",
      "dti_registration",
      "cor",
      "",
    ]);
    expect(
      (form.getAll("files") as File[]).map((file) => file.name),
    ).toEqual([
      "business-permit.pdf",
      "dti-registration.pdf",
      "certificate-of-registration.pdf",
      "quotation.pdf",
    ]);
  });

  it("keeps legacy generic records working and shows attached/missing typed files without verification claims", async () => {
    fetchMock.mockImplementationOnce(async () =>
      jsonResponse({
        data: [
          {
            id: "method-typed",
            project_id: 7,
            activity_type: "direct_acquisition_goods",
            method_description: "Purchase of school supplies",
            recorded_at: "2026-12-18T08:00:00.000Z",
            documents: [
              {
                id: "doc-permit",
                procurement_document_type: "business_permit",
                file_name: "business-permit.pdf",
              },
              {
                id: "doc-extra",
                procurement_document_type: null,
                file_name: "quotation.pdf",
              },
            ],
          },
          {
            id: "method-legacy",
            project_id: 7,
            activity_type: null,
            method_description: "Small value procurement",
            recorded_at: "2026-12-17T08:00:00.000Z",
            documents: [
              {
                id: "doc-legacy",
                procurement_document_type: null,
                file_name: "legacy-support.pdf",
              },
            ],
          },
        ],
        options: { bids: [], awards: [] },
      }),
    );

    renderModal();

    expect(
      await screen.findByText("Purchase of school supplies"),
    ).toBeTruthy();
    expect(
      screen.getByText("Required Supplier Documents (per purchase)"),
    ).toBeTruthy();
    expect(screen.getByText("Business Permit")).toBeTruthy();
    expect(screen.getByText("DTI Registration")).toBeTruthy();
    expect(
      screen.getByText("Certificate of Registration (COR)"),
    ).toBeTruthy();
    expect(screen.getByText("business-permit.pdf")).toBeTruthy();
    expect(screen.getAllByText("Missing")).toHaveLength(2);
    expect(screen.getByText("quotation.pdf")).toBeTruthy();
    expect(screen.getByText("Small value procurement")).toBeTruthy();
    expect(screen.getByText("legacy-support.pdf")).toBeTruthy();
    expect(
      screen.getByText(/It does not mean the documents were verified/i),
    ).toBeTruthy();
    expect(
      screen.getByText(/does not prove legal compliance/i),
    ).toBeTruthy();
  });

  it("clears selected supplier files when the activity type is changed away from direct acquisition", async () => {
    renderModal();

    fireEvent.change(
      await screen.findByLabelText(/Procurement Method \/ Description/i),
      { target: { value: "Purchase of school supplies" } },
    );
    fireEvent.click(
      screen.getByRole("combobox", { name: /Procurement Activity Type/i }),
    );
    fireEvent.click(
      screen.getByRole("option", { name: DIRECT_ACQUISITION_LABEL }),
    );

    attachRequiredFiles();
    expect(screen.getByText("Selected: business-permit.pdf")).toBeTruthy();

    const openTypeSelect = () =>
      fireEvent.click(
        screen.getByRole("combobox", { name: /Procurement Activity Type/i }),
      );

    openTypeSelect();
    fireEvent.click(
      screen.getByRole("option", {
        name: /Other procurement activity \/ general record/i,
      }),
    );

    openTypeSelect();
    fireEvent.click(
      screen.getByRole("option", { name: DIRECT_ACQUISITION_LABEL }),
    );

    expect(screen.getAllByText("Not selected")).toHaveLength(3);
    expect(screen.queryByText(/^Selected:/)).toBeNull();

    openTypeSelect();
    fireEvent.click(
      screen.getByRole("option", {
        name: /Other procurement activity \/ general record/i,
      }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: /Save Procurement Record/i }),
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const postCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        url === "/api/procurement-methods" &&
        (init as RequestInit | undefined)?.method === "POST",
    );
    const form = (postCall?.[1] as RequestInit).body as FormData;
    expect(form.getAll("files")).toHaveLength(0);
    expect(form.getAll("document_types")).toHaveLength(0);
  });
});
