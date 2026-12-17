import { NextRequest, NextResponse } from "next/server";
import { isRealIsoDate } from "@/lib/reportArchive";
import {
  RECEIVED_FUND_REPORT_LIMIT,
  receivedFundsInPeriod,
} from "@/lib/reports";
import { requireApprovedReceivedFundViewer } from "@/lib/serverAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const errorResponse = (error: string, status: number) =>
  NextResponse.json({ error }, { status });

/**
 * Returns saved funds-received entries for the signed-in SK official's own
 * barangay within an inclusive received_date period. Only the date and amount
 * are returned; source text and supporting files stay out of report loading.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await requireApprovedReceivedFundViewer();
    if ("error" in auth) return auth.error;

    const { admin, barangay } = auth;
    if (!barangay) {
      return errorResponse(
        "Forbidden. Only an approved SK official may load received funds for a report.",
        403,
      );
    }

    const from = req.nextUrl.searchParams.get("from");
    const to = req.nextUrl.searchParams.get("to");
    if (
      !isRealIsoDate(from) ||
      !isRealIsoDate(to) ||
      from > to
    ) {
      return errorResponse(
        "Invalid date range. Use real YYYY-MM-DD from and to dates with from not after to.",
        400,
      );
    }

    const { data, error } = await admin
      .from("received_funds")
      .select("received_date, amount_centavos")
      .eq("barangay", barangay)
      .gte("received_date", from)
      .lte("received_date", to)
      .order("received_date", { ascending: false })
      .order("recorded_at", { ascending: false })
      .limit(RECEIVED_FUND_REPORT_LIMIT);

    if (error) {
      console.error("Failed to load received funds for a report.", {
        code: error.code,
      });
      return errorResponse("Failed to load received funds for this report.", 500);
    }

    const rows = (data ?? []) as { received_date?: unknown; amount_centavos?: unknown }[];
    const entries = receivedFundsInPeriod(rows, {
      periodStart: from,
      periodEnd: to,
    });
    const totalCentavos = entries.reduce(
      (total, entry) => total + entry.amount_centavos,
      0,
    );

    return NextResponse.json({
      data: entries,
      meta: {
        count: entries.length,
        total_recorded_centavos: totalCentavos,
        truncated: rows.length >= RECEIVED_FUND_REPORT_LIMIT,
        limit: RECEIVED_FUND_REPORT_LIMIT,
        barangay,
        from,
        to,
        synced_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    console.error("Unexpected received-fund report lookup failure.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return errorResponse("Internal server error.", 500);
  }
}
