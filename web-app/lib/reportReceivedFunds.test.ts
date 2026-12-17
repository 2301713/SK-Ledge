import { describe, expect, it, vi } from "vitest";
import { loadReportReceivedFunds } from "./reportReceivedFunds";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("loadReportReceivedFunds", () => {
  it("requests the selected period and returns the entries and truncation flag", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        data: [{ received_date: "2026-01-15", amount_centavos: 5000 }],
        meta: { truncated: true },
      }),
    );

    const result = await loadReportReceivedFunds(
      "2026-01-01",
      "2026-01-31",
      fetchImpl as unknown as typeof fetch,
    );

    expect(fetchImpl).toHaveBeenCalledWith(
      "/api/reports/received-funds?from=2026-01-01&to=2026-01-31",
      { cache: "no-store", credentials: "same-origin" },
    );
    expect(result).toEqual({
      entries: [{ received_date: "2026-01-15", amount_centavos: 5000 }],
      truncated: true,
    });
  });

  it("returns an empty list without truncation for a valid empty response", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ data: [], meta: { truncated: false } }),
    );

    const result = await loadReportReceivedFunds(
      "2026-01-01",
      "2026-01-31",
      fetchImpl as unknown as typeof fetch,
    );

    expect(result).toEqual({ entries: [], truncated: false });
  });

  it("throws the server error when the request fails", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ error: "Failed to load received funds for this report." }, 500),
    );

    await expect(
      loadReportReceivedFunds(
        "2026-01-01",
        "2026-01-31",
        fetchImpl as unknown as typeof fetch,
      ),
    ).rejects.toThrow("Failed to load received funds for this report.");
  });

  it("throws when the network request itself fails", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("network down");
    });

    await expect(
      loadReportReceivedFunds(
        "2026-01-01",
        "2026-01-31",
        fetchImpl as unknown as typeof fetch,
      ),
    ).rejects.toThrow("Failed to load received funds");
  });

  it("throws when the response body has no valid entry list", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ data: null }));

    await expect(
      loadReportReceivedFunds(
        "2026-01-01",
        "2026-01-31",
        fetchImpl as unknown as typeof fetch,
      ),
    ).rejects.toThrow("Received-fund data could not be read.");
  });
});
