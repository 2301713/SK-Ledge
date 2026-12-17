import type { ReceivedFundEntry } from "./reports";

export interface ReportReceivedFunds {
  entries: ReceivedFundEntry[];
  truncated: boolean;
}

/**
 * Loads saved funds-received entries for the Financial Summary. A failed or
 * malformed response throws so the caller does not generate a summary with a
 * misleading zero total.
 */
export async function loadReportReceivedFunds(
  from: string,
  to: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ReportReceivedFunds> {
  const params = new URLSearchParams({ from, to });
  let response: Response;

  try {
    response = await fetchImpl(`/api/reports/received-funds?${params.toString()}`, {
      cache: "no-store",
      credentials: "same-origin",
    });
  } catch {
    throw new Error(
      "Failed to load received funds. Check your connection and try again. The financial summary was not generated.",
    );
  }

  const body = (await response.json().catch(() => null)) as {
    data?: ReceivedFundEntry[];
    meta?: { truncated?: boolean };
    error?: string;
  } | null;

  if (!response.ok) {
    throw new Error(
      body?.error ||
        "Failed to load received funds. The financial summary was not generated.",
    );
  }

  if (!Array.isArray(body?.data)) {
    throw new Error(
      "Received-fund data could not be read. The financial summary was not generated.",
    );
  }

  return {
    entries: body.data,
    truncated: Boolean(body.meta?.truncated),
  };
}
