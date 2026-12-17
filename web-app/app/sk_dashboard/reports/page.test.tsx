// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import {
  createSupabaseMockState,
  type SupabaseMockState,
} from "@/test-utils/supabaseMock";

const mockRef = vi.hoisted(() => ({
  state: null as unknown as SupabaseMockState,
  nav: { push: vi.fn(), replace: vi.fn() },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => mockRef.nav,
}));

vi.mock("@/components/dashboard/SideBar", () => ({ default: () => null }));
vi.mock("@/components/dashboard/ui/TopBar", () => ({ default: () => null }));

vi.mock("@/lib/useToast", () => ({
  useToast: () => ({
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  }),
}));

vi.mock("@/lib/reportPdf", () => ({
  buildReportPdf: () => ({
    output: () => new ArrayBuffer(8),
  }),
  downloadReportPdf: vi.fn(),
}));

vi.mock("@/lib/supabase", async () => {
  const { buildSupabaseBrowserModule } = await import(
    "@/test-utils/supabaseBrowserMock"
  );
  return buildSupabaseBrowserModule(mockRef);
});

import ReportsPage from "./page";

function jsonResponse(body: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    json: async () => body,
  } as Response;
}

let fetchMock: ReturnType<typeof vi.fn>;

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

  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";

    if (url.startsWith("/api/report-archives") && method === "GET") {
      return jsonResponse({ data: [] });
    }
    if (url === "/api/report-archives" && method === "POST") {
      return jsonResponse({ data: { id: "archive-1" } });
    }
    if (url.startsWith("/api/records")) {
      return jsonResponse({ data: [] });
    }
    if (url.startsWith("/api/reports/received-funds")) {
      return jsonResponse({ data: [], meta: { truncated: false } });
    }

    return jsonResponse({ error: "Unexpected request" }, false, 500);
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function openDateStep() {
  render(<ReportsPage />);
  await screen.findByText("Select Reports");
  fireEvent.click(
    screen.getByRole("heading", { name: "Financial Summary" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  await screen.findByText("Select Date Range");
}

describe("report period presets", () => {
  it("generates and archives exact leap-year February month dates", async () => {
    await openDateStep();

    fireEvent.change(screen.getByLabelText("Reporting Period"), {
      target: { value: "monthly" },
    });
    fireEvent.change(screen.getByLabelText("Year"), {
      target: { value: "2024" },
    });
    fireEvent.change(screen.getByLabelText("Month"), {
      target: { value: "2" },
    });

    const start = screen.getByLabelText("Start Date") as HTMLInputElement;
    const end = screen.getByLabelText("End Date") as HTMLInputElement;
    expect(start.value).toBe("2024-02-01");
    expect(end.value).toBe("2024-02-29");
    expect(start.disabled).toBe(true);
    expect(end.disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByText("Review & Generate");
    fireEvent.click(
      screen.getByRole("button", { name: "Generate COA Reports" }),
    );

    await waitFor(() => {
      const urls = fetchMock.mock.calls.map(([url]) => String(url));
      expect(urls).toContain(
        "/api/records?limit=500&from=2024-02-01&to=2024-02-29",
      );
      expect(urls).toContain(
        "/api/reports/received-funds?from=2024-02-01&to=2024-02-29",
      );
    });

    const saveButtons = await screen.findAllByRole("button", {
      name: /Save to vault/i,
    });
    fireEvent.click(saveButtons[1]);

    await waitFor(() => {
      const archiveCall = fetchMock.mock.calls.find(
        ([url, init]) =>
          String(url) === "/api/report-archives" &&
          (init as RequestInit | undefined)?.method === "POST",
      );
      expect(archiveCall).toBeTruthy();
      const form = (archiveCall?.[1] as RequestInit).body as FormData;
      expect(form.get("report_kind")).toBe("financial-summary");
      expect(form.get("period_start")).toBe("2024-02-01");
      expect(form.get("period_end")).toBe("2024-02-29");
    });
  });

  it("restores custom dates after a preset and keeps custom validation", async () => {
    await openDateStep();

    const start = screen.getByLabelText("Start Date") as HTMLInputElement;
    const end = screen.getByLabelText("End Date") as HTMLInputElement;
    expect(start.disabled).toBe(false);

    fireEvent.change(start, { target: { value: "2025-03-01" } });
    fireEvent.change(end, { target: { value: "2025-03-15" } });

    fireEvent.change(screen.getByLabelText("Reporting Period"), {
      target: { value: "quarterly" },
    });
    expect(start.disabled).toBe(true);
    expect(start.value).not.toBe("2025-03-01");

    fireEvent.change(screen.getByLabelText("Reporting Period"), {
      target: { value: "custom" },
    });
    expect(start.disabled).toBe(false);
    expect(start.value).toBe("2025-03-01");
    expect(end.value).toBe("2025-03-15");

    fireEvent.change(start, { target: { value: "2025-03-20" } });
    expect(
      screen.getByText("Start date cannot be after end date"),
    ).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Next" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);

    fireEvent.change(start, { target: { value: "2025-03-01" } });
    expect(
      (screen.getByRole("button", { name: "Next" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });
});
