import { describe, expect, it } from "vitest";
import type { LedgerRecord } from "./records";
import { presetDateRange } from "./reportPeriods";
import {
  buildFinancialSummaryReport,
  buildLiquidationReport,
  buildReport,
  isInPeriod,
  manilaDate,
  reportFileName,
  type ReportMeta,
} from "./reports";

const meta: ReportMeta = {
  barangay: "Adia, Agoncillo",
  periodStart: "2026-01-01",
  periodEnd: "2026-03-31",
  generatedBy: "Maria Santos",
  generatedAt: "2026-04-01T08:00:00.000Z",
  includeReceipts: true,
};

function expense(
  id: string,
  amount: number,
  createdAt: string,
  overrides: Partial<LedgerRecord> = {},
): LedgerRecord {
  return {
    id,
    record_type: "expense",
    amount,
    created_at: createdAt,
    payee: "Supplier",
    purpose: "Office supplies",
    category: "Supplies",
    dv_number: "DV-001",
    compliance_status: "Clean",
    blockchain_tx_hash: "0xabc",
    ...overrides,
  };
}

describe("isInPeriod", () => {
  it("uses Manila calendar days for the period boundary", () => {
    expect(isInPeriod("2026-03-01T16:30:00.000Z", "2026-03-02", "2026-03-02")).toBe(
      true,
    );
    expect(isInPeriod("2026-02-28T15:59:00.000Z", "2026-03-01", "2026-03-31")).toBe(
      false,
    );
    expect(isInPeriod("2026-02-28T16:00:00.000Z", "2026-03-01", "2026-03-31")).toBe(
      true,
    );
  });

  it("rejects missing or invalid timestamps", () => {
    expect(isInPeriod(null, "2026-01-01", "2026-12-31")).toBe(false);
    expect(isInPeriod("not-a-date", "2026-01-01", "2026-12-31")).toBe(false);
    expect(manilaDate("2026-06-15T04:00:00.000Z")).toBe("2026-06-15");
  });
});

describe("buildLiquidationReport", () => {
  it("includes only expenses in the period, oldest first, and totals them", () => {
    const records: LedgerRecord[] = [
      expense("late", 30000, "2026-03-10T02:00:00.000Z"),
      expense("early", 10050, "2026-01-05T02:00:00.000Z"),
      expense("outside", 99900, "2026-04-01T02:00:00.000Z"),
      {
        id: "allocation-1",
        record_type: "allocation",
        amount: 500000,
        created_at: "2026-02-01T02:00:00.000Z",
      },
    ];

    const report = buildLiquidationReport(records, {}, meta);

    expect(report.rows.map((row) => row.date)).toEqual([
      "2026-01-05",
      "2026-03-10",
    ]);
    expect(report.totalCentavos).toBe(40050);
    expect(report.receiptCount).toBe(0);
    expect(report.missingReceipts).toBe(2);
    expect(report.truncated).toBe(false);
  });

  it("attaches receipts by expense id and counts missing ones", () => {
    const records = [
      expense("with-receipt", 10000, "2026-02-01T02:00:00.000Z"),
      expense("without-receipt", 20000, "2026-02-02T02:00:00.000Z"),
    ];

    const report = buildLiquidationReport(
      records,
      {
        "with-receipt": [
          { fileName: "receipt.pdf", sha256: "a".repeat(64) },
        ],
      },
      meta,
    );

    expect(report.receiptCount).toBe(1);
    expect(report.missingReceipts).toBe(1);
    expect(report.rows[0].receipts[0].fileName).toBe("receipt.pdf");
    expect(report.rows[1].receipts).toEqual([]);
  });

  it("exposes the persisted expense date and payment details separately", () => {
    const report = buildLiquidationReport(
      [
        expense("paid", 10000, "2026-02-01T02:00:00.000Z", {
          expense_date: "2026-01-28",
          payment_date: "2026-02-02",
          payment_reference: "Check No. 001234",
        }),
        expense("unpaid", 20000, "2026-02-03T02:00:00.000Z"),
      ],
      {},
      meta,
    );

    expect(report.rows[0]).toMatchObject({
      date: "2026-02-01",
      expenseDate: "2026-01-28",
      paymentDate: "2026-02-02",
      paymentReference: "Check No. 001234",
    });
    expect(report.rows[1]).toMatchObject({
      expenseDate: "",
      paymentDate: "",
      paymentReference: "",
    });
  });

  it("does not report missing receipts when receipts were excluded", () => {
    const report = buildLiquidationReport(
      [expense("one", 10000, "2026-02-01T02:00:00.000Z")],
      {},
      { ...meta, includeReceipts: false },
    );

    expect(report.missingReceipts).toBeNull();
  });
});

describe("buildFinancialSummaryReport", () => {
  it("sums each record type, remaining balance, utilization, and categories", () => {
    const records: LedgerRecord[] = [
      {
        record_type: "allocation",
        amount: 1_000_000,
        created_at: "2026-01-10T02:00:00.000Z",
      },
      expense("e1", 200_000, "2026-01-11T02:00:00.000Z", {
        category: "Supplies",
      }),
      expense("e2", 50_000, "2026-01-12T02:00:00.000Z", {
        category: "Travel",
      }),
      expense("e3", 50_000, "2026-01-13T02:00:00.000Z", {
        category: "Supplies",
      }),
      {
        record_type: "award",
        amount: 300_000,
        created_at: "2026-01-20T02:00:00.000Z",
      },
      expense("outside", 999_999, "2025-12-31T02:00:00.000Z"),
    ];

    const report = buildFinancialSummaryReport(records, meta);

    expect(report.totals).toEqual({
      allocatedCentavos: 1_000_000,
      expenseCentavos: 300_000,
      awardCentavos: 300_000,
      remainingCentavos: 700_000,
      utilization: 0.3,
      receivedFundsCentavos: 0,
    });
    expect(report.receivedFundsCount).toBe(0);
    expect(report.receivedFundsTruncated).toBe(false);
    expect(report.categories).toEqual([
      { label: "Supplies", amountCentavos: 250_000, share: 250_000 / 300_000 },
      { label: "Travel", amountCentavos: 50_000, share: 50_000 / 300_000 },
    ]);
  });

  it("handles an empty period without dividing by zero", () => {
    const report = buildFinancialSummaryReport([], meta);

    expect(report.totals.utilization).toBe(0);
    expect(report.categories).toEqual([]);
    expect(report.totals.receivedFundsCentavos).toBe(0);
    expect(report.receivedFundsCount).toBe(0);
  });

  it("sums multiple received-fund entries without changing other totals", () => {
    const records: LedgerRecord[] = [
      {
        record_type: "allocation",
        amount: 1_000_000,
        created_at: "2026-01-10T02:00:00.000Z",
      },
      expense("e1", 300_000, "2026-01-11T02:00:00.000Z"),
    ];
    const receivedFunds = [
      { received_date: "2026-01-05", amount_centavos: 500_000 },
      { received_date: "2026-02-20", amount_centavos: 125_050 },
      { received_date: "2026-03-31", amount_centavos: 1 },
    ];

    const report = buildFinancialSummaryReport(records, meta, receivedFunds);

    expect(report.totals.receivedFundsCentavos).toBe(625_051);
    expect(report.receivedFundsCount).toBe(3);
    expect(report.totals.allocatedCentavos).toBe(1_000_000);
    expect(report.totals.expenseCentavos).toBe(300_000);
    expect(report.totals.awardCentavos).toBe(0);
    expect(report.totals.remainingCentavos).toBe(700_000);
    expect(report.totals.utilization).toBe(0.3);
  });

  it("filters received funds by inclusive received_date boundaries only", () => {
    const receivedFunds = [
      { received_date: "2025-12-31", amount_centavos: 101 },
      { received_date: "2026-01-01", amount_centavos: 200 },
      { received_date: "2026-02-15", amount_centavos: 300 },
      { received_date: "2026-03-31", amount_centavos: 400 },
      { received_date: "2026-04-01", amount_centavos: 500 },
      { received_date: "not-a-date", amount_centavos: 600 },
      { received_date: "2026-02-01", amount_centavos: 700 },
    ];

    const report = buildFinancialSummaryReport([], meta, receivedFunds);

    expect(report.receivedFundsCount).toBe(4);
    expect(report.totals.receivedFundsCentavos).toBe(1_600);
  });

  it("keeps preset period dates unchanged and filters inclusively", () => {
    const range = presetDateRange("monthly", {
      year: 2024,
      month: 2,
      quarter: 1,
      half: 1,
    });
    const presetMeta: ReportMeta = {
      ...meta,
      periodStart: range.startDate,
      periodEnd: range.endDate,
    };
    const records = [
      expense("feb-start", 10_000, "2024-02-01T00:00:00+08:00"),
      expense("feb-end", 20_000, "2024-02-29T23:59:59+08:00"),
      expense("mar-start", 40_000, "2024-03-01T00:00:00+08:00"),
      expense("jan-end", 80_000, "2024-01-31T23:59:59+08:00"),
    ];
    const receivedFunds = [
      { received_date: "2024-01-31", amount_centavos: 1 },
      { received_date: "2024-02-01", amount_centavos: 200 },
      { received_date: "2024-02-29", amount_centavos: 300 },
      { received_date: "2024-03-01", amount_centavos: 400 },
    ];

    const report = buildFinancialSummaryReport(
      records,
      presetMeta,
      receivedFunds,
    );

    expect(report.meta.periodStart).toBe("2024-02-01");
    expect(report.meta.periodEnd).toBe("2024-02-29");
    expect(report.totals.expenseCentavos).toBe(30_000);
    expect(report.totals.receivedFundsCentavos).toBe(500);
    expect(report.receivedFundsCount).toBe(2);
  });

  it("keeps received funds out of liquidation reports and carries the truncation flag", () => {
    const records = [expense("e1", 50_000, "2026-01-11T02:00:00.000Z")];
    const receivedFunds = [
      { received_date: "2026-01-15", amount_centavos: 999_999 },
    ];

    const liquidation = buildReport("liquidation", records, {}, meta, {
      receivedFunds,
      receivedFundsTruncated: true,
    });
    expect(liquidation.kind).toBe("liquidation");
    expect(liquidation.kind === "liquidation" && liquidation.totalCentavos).toBe(
      50_000,
    );

    const summary = buildReport("financial-summary", records, {}, meta, {
      receivedFunds,
      receivedFundsTruncated: true,
    });
    expect(summary.kind).toBe("financial-summary");
    if (summary.kind === "financial-summary") {
      expect(summary.totals.receivedFundsCentavos).toBe(999_999);
      expect(summary.receivedFundsTruncated).toBe(true);
      expect(summary.truncated).toBe(false);
    }
  });
});

describe("record window cap", () => {
  it("flags reports built from the capped record window", () => {
    const records = Array.from({ length: 500 }, (_, index) =>
      expense(`e${index}`, 100, "2026-02-01T02:00:00.000Z"),
    );

    expect(buildLiquidationReport(records, {}, meta).truncated).toBe(true);
  });
});

describe("reportFileName", () => {
  it("slugifies the barangay and includes the period", () => {
    expect(reportFileName("liquidation", "Adia, Agoncillo", "2026-01-01", "2026-03-31")).toBe(
      "liquidation-report_adia-agoncillo_2026-01-01_2026-03-31.pdf",
    );
    expect(reportFileName("financial-summary", "Peñarrubia", "2026-01-01", "2026-01-31")).toBe(
      "financial-summary_penarrubia_2026-01-01_2026-01-31.pdf",
    );
  });
});
