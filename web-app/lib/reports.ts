import type { LedgerRecord } from "./records";

export const REPORT_KINDS = ["liquidation", "financial-summary"] as const;

export type ReportKind = (typeof REPORT_KINDS)[number];

export interface ReportMeta {
  barangay: string;
  periodStart: string;
  periodEnd: string;
  generatedBy: string;
  generatedAt: string;
  includeReceipts: boolean;
}

export interface ReceiptAttachment {
  fileName: string;
  sha256: string;
}

/** Receipts keyed by `documents.expense_id`. */
export type ReceiptLookup = Record<string, ReceiptAttachment[]>;

export interface LiquidationRow {
  /** Manila calendar date the record was created in the database. */
  date: string;
  /** User-entered expense date, or empty when not recorded. */
  expenseDate: string;
  /** User-entered payment date, or empty when not supplied. */
  paymentDate: string;
  /** User-entered cheque number or payment reference. */
  paymentReference: string;
  dvNumber: string;
  payee: string;
  purpose: string;
  category: string;
  amountCentavos: number;
  complianceStatus: string;
  txHash: string;
  receipts: ReceiptAttachment[];
}

export interface LiquidationReport {
  kind: "liquidation";
  meta: ReportMeta;
  rows: LiquidationRow[];
  totalCentavos: number;
  /** Null when receipts were excluded from the request. */
  missingReceipts: number | null;
  receiptCount: number;
  truncated: boolean;
}

export interface CategoryTotal {
  label: string;
  amountCentavos: number;
  share: number;
}

export interface ReceivedFundEntry {
  /** Calendar date (YYYY-MM-DD) the funds were received. */
  received_date: string;
  amount_centavos: number;
}

export interface ReceivedFundInput {
  received_date?: unknown;
  amount_centavos?: unknown;
}

export interface FinancialSummaryReport {
  kind: "financial-summary";
  meta: ReportMeta;
  totals: {
    allocatedCentavos: number;
    expenseCentavos: number;
    awardCentavos: number;
    remainingCentavos: number;
    utilization: number;
    /** Recorded funds received, kept separate from every other total. */
    receivedFundsCentavos: number;
  };
  categories: CategoryTotal[];
  /** Number of saved funds-received entries in the period. */
  receivedFundsCount: number;
  truncated: boolean;
  receivedFundsTruncated: boolean;
}

export type GeneratedReport = LiquidationReport | FinancialSummaryReport;

const MANILA_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Manila",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const MAX_RECORDS_NOTE = 500;

/** Cap for saved funds-received entries loaded for the Financial Summary. */
export const RECEIVED_FUND_REPORT_LIMIT = 500;

const REPORT_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isReportDate(value: unknown): value is string {
  if (typeof value !== "string" || !REPORT_DATE_RE.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

/**
 * Filters saved funds-received entries by inclusive received_date boundaries.
 * Uses the stored calendar date; recorded_at is never used for the period.
 */
export function receivedFundsInPeriod(
  entries: readonly ReceivedFundInput[],
  meta: Pick<ReportMeta, "periodStart" | "periodEnd">,
): ReceivedFundEntry[] {
  const result: ReceivedFundEntry[] = [];

  for (const entry of entries) {
    if (!isReportDate(entry.received_date)) continue;
    if (
      entry.received_date < meta.periodStart ||
      entry.received_date > meta.periodEnd
    ) {
      continue;
    }
    const amount = Number(entry.amount_centavos);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    result.push({
      received_date: entry.received_date,
      amount_centavos: Math.trunc(amount),
    });
  }

  return result;
}

function toCentavos(value: unknown): number {
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : 0;
}

/** Calendar date (YYYY-MM-DD) in Philippine time, or "" for a bad timestamp. */
export function manilaDate(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) {
    return "";
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : MANILA_DATE.format(date);
}

export function isInPeriod(
  value: unknown,
  startDate: string,
  endDate: string,
): boolean {
  const date = manilaDate(value);
  return date.length > 0 && date >= startDate && date <= endDate;
}

export function expensesInPeriod(
  records: readonly LedgerRecord[],
  meta: Pick<ReportMeta, "periodStart" | "periodEnd">,
): LedgerRecord[] {
  return records.filter(
    (record) =>
      record.record_type === "expense" &&
      isInPeriod(record.created_at, meta.periodStart, meta.periodEnd),
  );
}

export function buildLiquidationReport(
  records: readonly LedgerRecord[],
  receipts: ReceiptLookup,
  meta: ReportMeta,
): LiquidationReport {
  const expenses = expensesInPeriod(records, meta)
    .slice()
    .sort((a, b) => {
      const aTime = a.created_at ? Date.parse(a.created_at) : 0;
      const bTime = b.created_at ? Date.parse(b.created_at) : 0;
      return aTime - bTime;
    });

  const rows: LiquidationRow[] = expenses.map((expense) => {
    const attachments =
      typeof expense.id === "string" ? receipts[expense.id] ?? [] : [];

    return {
      date: manilaDate(expense.created_at),
      expenseDate:
        typeof expense.expense_date === "string" ? expense.expense_date : "",
      paymentDate:
        typeof expense.payment_date === "string" ? expense.payment_date : "",
      paymentReference:
        typeof expense.payment_reference === "string"
          ? expense.payment_reference
          : "",
      dvNumber: String(expense.dv_number ?? expense.reference_number ?? ""),
      payee: String(expense.payee ?? ""),
      purpose: String(expense.purpose ?? ""),
      category: String(expense.category ?? "Uncategorized"),
      amountCentavos: toCentavos(expense.amount),
      complianceStatus: String(expense.compliance_status ?? "Pending"),
      txHash: String(expense.blockchain_tx_hash ?? ""),
      receipts: attachments,
    };
  });

  return {
    kind: "liquidation",
    meta,
    rows,
    totalCentavos: rows.reduce((total, row) => total + row.amountCentavos, 0),
    missingReceipts: meta.includeReceipts
      ? rows.filter((row) => row.receipts.length === 0).length
      : null,
    receiptCount: rows.reduce((total, row) => total + row.receipts.length, 0),
    truncated: records.length >= MAX_RECORDS_NOTE,
  };
}

export function buildFinancialSummaryReport(
  records: readonly LedgerRecord[],
  meta: ReportMeta,
  receivedFunds: readonly ReceivedFundInput[] = [],
  options: { receivedFundsTruncated?: boolean } = {},
): FinancialSummaryReport {
  const inPeriod = records.filter((record) =>
    isInPeriod(record.created_at, meta.periodStart, meta.periodEnd),
  );

  const fundsInPeriod = receivedFundsInPeriod(receivedFunds, meta);
  const receivedFundsCentavos = fundsInPeriod.reduce(
    (total, entry) => total + entry.amount_centavos,
    0,
  );

  const sumType = (type: LedgerRecord["record_type"]) =>
    inPeriod
      .filter((record) => record.record_type === type)
      .reduce((total, record) => total + toCentavos(record.amount), 0);

  const allocatedCentavos = sumType("allocation");
  const expenseCentavos = sumType("expense");
  const awardCentavos = sumType("award");

  const categoryTotals = new Map<string, number>();
  for (const expense of inPeriod) {
    if (expense.record_type !== "expense") {
      continue;
    }
    const label = String(expense.category ?? "").trim() || "Uncategorized";
    categoryTotals.set(
      label,
      (categoryTotals.get(label) ?? 0) + toCentavos(expense.amount),
    );
  }

  const categories: CategoryTotal[] = [...categoryTotals.entries()]
    .map(([label, amountCentavos]) => ({
      label,
      amountCentavos,
      share: expenseCentavos > 0 ? amountCentavos / expenseCentavos : 0,
    }))
    .sort((a, b) => b.amountCentavos - a.amountCentavos);

  return {
    kind: "financial-summary",
    meta,
    totals: {
      allocatedCentavos,
      expenseCentavos,
      awardCentavos,
      remainingCentavos: allocatedCentavos - expenseCentavos,
      utilization:
        allocatedCentavos > 0 ? expenseCentavos / allocatedCentavos : 0,
      receivedFundsCentavos,
    },
    categories,
    receivedFundsCount: fundsInPeriod.length,
    truncated: records.length >= MAX_RECORDS_NOTE,
    receivedFundsTruncated: options.receivedFundsTruncated ?? false,
  };
}

export function buildReport(
  kind: ReportKind,
  records: readonly LedgerRecord[],
  receipts: ReceiptLookup,
  meta: ReportMeta,
  extras: {
    receivedFunds?: readonly ReceivedFundInput[];
    receivedFundsTruncated?: boolean;
  } = {},
): GeneratedReport {
  return kind === "liquidation"
    ? buildLiquidationReport(records, receipts, meta)
    : buildFinancialSummaryReport(
        records,
        meta,
        extras.receivedFunds ?? [],
        { receivedFundsTruncated: extras.receivedFundsTruncated },
      );
}

export function formatPesos(centavos: number): string {
  return (centavos / 100).toFixed(2);
}

export function formatPercent(ratio: number): string {
  return `${(ratio * 100).toFixed(1)}%`;
}

export function reportFileName(
  kind: ReportKind,
  barangay: string,
  startDate: string,
  endDate: string,
): string {
  const slug =
    barangay
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "sk";

  const prefix =
    kind === "liquidation" ? "liquidation-report" : "financial-summary";

  return `${prefix}_${slug}_${startDate}_${endDate}.pdf`;
}
