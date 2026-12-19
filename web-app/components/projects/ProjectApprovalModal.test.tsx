// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import ProjectApprovalModal, {
  type ApprovalProject,
} from "./ProjectApprovalModal";

const MINUTES_ID = "11111111-1111-4111-8111-111111111111";
const RESOLUTION_ID = "22222222-2222-4222-8222-222222222222";

const proposedProject: ApprovalProject = {
  id: 7,
  name: "Barangay Sports Fest",
  status: "Proposed",
  is_open_for_bidding: false,
  bid_deadline: null,
  status_updated_at: "2026-12-01T00:00:00.000Z",
};

const approvedProject: ApprovalProject = {
  ...proposedProject,
  status: "Approved",
  approval_date: "2026-12-03T00:00:00.000Z",
};

const savedDecision = {
  id: "decision-1",
  project_id: 7,
  outcome: "Approved",
  meeting_date: "2026-12-01",
  resolution_number: "SK Resolution No. 2026-014",
  resolution_date: "2026-12-02",
  preparer_name: "Ana Reyes",
  preparer_role: "SK Secretary",
  chairperson_id: "chair-1",
  chairperson_approved_at: "2026-12-03T00:00:00.000Z",
  decision_remarks: "Approved by the majority during the regular session.",
  recorded_by: "chair-1",
  recorded_at: "2026-12-04T08:00:00.000Z",
  minutes_document_id: MINUTES_ID,
  resolution_document_id: RESOLUTION_ID,
  minutes_document: {
    id: MINUTES_ID,
    file_name: "minutes.pdf",
    mime_type: "application/pdf",
    size_bytes: 100,
    sha256: "a".repeat(64),
  },
  resolution_document: {
    id: RESOLUTION_ID,
    file_name: "resolution.pdf",
    mime_type: "application/pdf",
    size_bytes: 200,
    sha256: "b".repeat(64),
  },
  chairperson: { full_name: "Maria Santos" },
  recorder: { full_name: "Maria Santos" },
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

let fetchMock: ReturnType<typeof vi.fn>;
let onClose: ReturnType<typeof vi.fn>;
let onUpdated: ReturnType<typeof vi.fn>;

function renderModal(project: ApprovalProject = proposedProject) {
  return render(
    <ProjectApprovalModal
      project={project}
      roleType="SK_Chairperson"
      approvalStatus="approved"
      onClose={onClose}
      onUpdated={onUpdated}
    />,
  );
}

function fillDecisionFields() {
  fireEvent.change(screen.getByLabelText(/Resolution number/i), {
    target: { value: "SK Resolution No. 2026-014" },
  });
  fireEvent.change(screen.getByLabelText(/Preparer name/i), {
    target: { value: "Ana Reyes" },
  });
  fireEvent.change(screen.getByLabelText(/Preparer role \/ title/i), {
    target: { value: "SK Secretary" },
  });
  fireEvent.change(screen.getByLabelText(/Decision remarks \/ notes/i), {
    target: { value: "Approved by the majority during the regular session." },
  });
}

function attachFiles() {
  const fileInputs = document.querySelectorAll<HTMLInputElement>(
    'input[type="file"]',
  );

  fireEvent.change(fileInputs[0], {
    target: {
      files: [new File(["minutes"], "minutes.pdf", { type: "application/pdf" })],
    },
  });
  fireEvent.change(fileInputs[1], {
    target: {
      files: [
        new File(["resolution"], "resolution.pdf", { type: "application/pdf" }),
      ],
    },
  });
}

beforeEach(() => {
  onClose = vi.fn();
  onUpdated = vi.fn();

  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";

    if (url === "/api/projects/7/approval" && method === "GET") {
      return jsonResponse({ data: null });
    }

    if (url === "/api/documents" && method === "POST") {
      const form = init?.body as FormData;
      const kind = form.get("document_kind");
      return jsonResponse(
        {
          data: {
            id: kind === "meeting_minutes" ? MINUTES_ID : RESOLUTION_ID,
          },
        },
        201,
      );
    }

    if (url === "/api/projects/7/approval" && method === "POST") {
      return jsonResponse({ data: { id: "decision-1" } });
    }

    if (url.startsWith("/api/documents/") && method === "DELETE") {
      return jsonResponse({ data: { id: url.split("/").pop() } });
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

describe("ProjectApprovalModal decision form", () => {
  it("shows the required decision fields and blocks a save without files", async () => {
    renderModal();

    expect(screen.getByLabelText(/Recorded SK Council decision/i)).toBeTruthy();
    expect(
      screen.getByText(/Chairperson records that outcome and approves the minutes/i),
    ).toBeTruthy();
    expect(
      screen.getByText(/does not verify the vote, meeting/i),
    ).toBeTruthy();
    expect(screen.getByLabelText(/Meeting date/i)).toBeTruthy();
    expect(screen.getByLabelText(/Resolution number/i)).toBeTruthy();
    expect(screen.getByLabelText(/Resolution date/i)).toBeTruthy();
    expect(screen.getByLabelText(/Preparer name/i)).toBeTruthy();
    expect(screen.getByLabelText(/Preparer role \/ title/i)).toBeTruthy();
    expect(
      screen.getByLabelText(/Chairperson document-approval date/i),
    ).toBeTruthy();
    expect(screen.getByLabelText(/Meeting minutes file/i)).toBeTruthy();
    expect(screen.getByLabelText(/Resolution file/i)).toBeTruthy();

    fillDecisionFields();

    fireEvent.click(
      screen.getByRole("button", { name: /Save Decision Record/i }),
    );

    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      expect.stringContaining("Upload both the meeting minutes"),
    );
    expect(
      fetchMock.mock.calls.filter(
        ([, init]) => (init as RequestInit | undefined)?.method === "POST",
      ),
    ).toHaveLength(0);
  });

  it("uploads both files and posts the complete decision", async () => {
    renderModal();
    fillDecisionFields();
    attachFiles();

    fireEvent.click(
      screen.getByRole("button", { name: /Save Decision Record/i }),
    );

    await waitFor(() => expect(onUpdated).toHaveBeenCalled());

    const uploadCalls = fetchMock.mock.calls.filter(
      ([url, init]) =>
        url === "/api/documents" &&
        (init as RequestInit | undefined)?.method === "POST",
    );

    expect(uploadCalls).toHaveLength(2);
    const kinds = uploadCalls.map(([, init]) =>
      ((init as RequestInit).body as FormData).get("document_kind"),
    );
    expect(kinds).toEqual(["meeting_minutes", "resolution"]);
    for (const [, init] of uploadCalls) {
      expect(((init as RequestInit).body as FormData).get("project_id")).toBe(
        "7",
      );
    }

    const approvalCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        url === "/api/projects/7/approval" &&
        (init as RequestInit | undefined)?.method === "POST",
    );
    expect(approvalCall).toBeDefined();

    expect(JSON.parse((approvalCall![1] as RequestInit).body as string)).toMatchObject(
      {
        action: "approve",
        outcome: "Approved",
        resolution_number: "SK Resolution No. 2026-014",
        preparer_name: "Ana Reyes",
        preparer_role: "SK Secretary",
        approval_remarks: "Approved by the majority during the regular session.",
        minutes_document_id: MINUTES_ID,
        resolution_document_id: RESOLUTION_ID,
      },
    );
    expect(onClose).toHaveBeenCalled();
  });

  it("removes the first upload when the second upload fails", async () => {
    fetchMock.mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";

        if (url === "/api/projects/7/approval" && method === "GET") {
          return jsonResponse({ data: null });
        }

        if (url === "/api/documents" && method === "POST") {
          const form = init?.body as FormData;
          if (form.get("document_kind") === "resolution") {
            return jsonResponse({ error: "Upload failed." }, 500);
          }
          return jsonResponse({ data: { id: MINUTES_ID } }, 201);
        }

        if (url === `/api/documents/${MINUTES_ID}` && method === "DELETE") {
          return jsonResponse({ data: { id: MINUTES_ID } });
        }

        return jsonResponse({ error: "Unexpected request." }, 500);
      },
    );

    renderModal();
    fillDecisionFields();
    attachFiles();

    fireEvent.click(
      screen.getByRole("button", { name: /Save Decision Record/i }),
    );

    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      expect.stringContaining("Upload failed."),
    );

    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          url === `/api/documents/${MINUTES_ID}` &&
          (init as RequestInit | undefined)?.method === "DELETE",
      ),
    ).toBe(true);
    expect(onUpdated).not.toHaveBeenCalled();
  });
});

describe("ProjectApprovalModal saved decision display", () => {
  it("shows the saved decision details and both attachment links", async () => {
    fetchMock.mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";

        if (url === "/api/projects/7/approval" && method === "GET") {
          return jsonResponse({ data: savedDecision });
        }

        return jsonResponse({ error: "Unexpected request." }, 500);
      },
    );

    renderModal(approvedProject);

    expect(
      await screen.findByText("SK Resolution No. 2026-014"),
    ).toBeTruthy();
    expect(screen.getByText("Recorded SK Council decision")).toBeTruthy();
    expect(screen.getByText("Chairperson document approval")).toBeTruthy();
    expect(screen.getByText("Council decision remarks")).toBeTruthy();
    expect(screen.getByText(/Ana Reyes · SK Secretary/)).toBeTruthy();
    expect(screen.getByText(/Maria Santos · Dec 3, 2026/)).toBeTruthy();
    expect(
      screen.getByText(/Approved by the majority during the regular session./),
    ).toBeTruthy();

    const minutesLink = screen.getByRole("link", { name: /minutes.pdf/i });
    const resolutionLink = screen.getByRole("link", {
      name: /resolution.pdf/i,
    });

    expect(minutesLink.getAttribute("href")).toBe(
      `/api/documents/${MINUTES_ID}`,
    );
    expect(resolutionLink.getAttribute("href")).toBe(
      `/api/documents/${RESOLUTION_ID}`,
    );
  });

  it("states that bidding does not wait for COA review or release funds", async () => {
    renderModal(approvedProject);

    expect(
      await screen.findByText(/Bidding can proceed without waiting for a COA review/i),
    ).toBeTruthy();
    expect(
      screen.getByText(/does not conduct the review or release funds/i),
    ).toBeTruthy();
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).includes("/api/audits")),
    ).toBe(false);
  });
});
