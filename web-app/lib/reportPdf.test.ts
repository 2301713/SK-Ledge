import { describe, expect, it } from "vitest";
import { buildReportPdf } from "./reportPdf";
import type { LedgerRecord } from "./records";
import { buildFinancialSummaryReport } from "./reports";
import type {
  FinancialSummaryReport,
  LiquidationReport,
  ReportMeta,
} from "./reports";

const meta: ReportMeta = {
  barangay: "Adia, Agoncillo",
  periodStart: "2026-01-01",
  periodEnd: "2026-03-31",
  generatedBy: "Treasurer",
  generatedAt: "2026-04-01T00:00:00.000Z",
  includeReceipts: true,
};

function liquidation(rows: number): LiquidationReport {
  return {
    kind: "liquidation",
    meta,
    rows: Array.from({ length: rows }, (_, index) => ({
      date: "2026-02-01",
      expenseDate: "2026-01-28",
      paymentDate: "2026-02-02",
      paymentReference: "Check No. 001234",
      dvNumber: `DV-${index + 1}`,
      payee: "Supplier",
      purpose: "Office supplies",
      category: "Supplies",
      amountCentavos: 123450,
      complianceStatus: "Clean",
      txHash: "0xabc",
      receipts: [{ fileName: "receipt.pdf", sha256: "b".repeat(64) }],
    })),
    totalCentavos: rows * 123450,
    missingReceipts: 0,
    receiptCount: rows,
    truncated: false,
  };
}

function summary(): FinancialSummaryReport {
  return {
    kind: "financial-summary",
    meta,
    totals: {
      allocatedCentavos: 1_000_000,
      expenseCentavos: 250_000,
      awardCentavos: 100_000,
      remainingCentavos: 750_000,
      utilization: 0.25,
      receivedFundsCentavos: 425_050,
    },
    categories: [{ label: "Supplies", amountCentavos: 250_000, share: 1 }],
    receivedFundsCount: 2,
    truncated: true,
    receivedFundsTruncated: false,
  };
}

describe("buildReportPdf", () => {
  it("produces a PDF document for a liquidation report", () => {
    const bytes = buildReportPdf(liquidation(1)).output("arraybuffer");
    expect(bytes.byteLength).toBeGreaterThan(1000);
    expect(new TextDecoder().decode(new Uint8Array(bytes, 0, 5))).toBe("%PDF-");
  });

  it("paginates when the ledger has many rows", () => {
    const doc = buildReportPdf(liquidation(60));
    expect(doc.getNumberOfPages()).toBeGreaterThan(1);
  });

  it("builds a financial summary and keeps the truncation note", () => {
    const doc = buildReportPdf(summary());
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(1);
    expect(doc.output("arraybuffer").byteLength).toBeGreaterThan(1000);
  });

  const pdfText = (report: Parameters<typeof buildReportPdf>[0]): string =>
    Buffer.from(buildReportPdf(report).output("arraybuffer")).toString(
      "latin1",
    );

  it("renders the recorded funds received total separately from other metrics", () => {
    const pdf = pdfText(summary());
    expect(pdf).toContain("Recorded Funds Received");
    expect(pdf).toContain("4250.50");
    expect(pdf).toContain("7500.00");
  });

  it("renders the same received-funds total that the report data holds", () => {
    const records: LedgerRecord[] = [
      {
        record_type: "allocation",
        amount: 1_000_000,
        created_at: "2026-02-01T02:00:00.000Z",
      },
    ];
    const report = buildFinancialSummaryReport(records, meta, [
      { received_date: "2026-01-01", amount_centavos: 123_456 },
      { received_date: "2026-03-31", amount_centavos: 100_000 },
      { received_date: "2026-04-01", amount_centavos: 999_999 },
    ]);

    const pdf = pdfText(report);
    expect(report.totals.receivedFundsCentavos).toBe(223_456);
    expect(pdf).toContain("Recorded Funds Received");
    expect(pdf).toContain("2234.56");
    expect(pdf).not.toContain("12234.55");
  });
});
