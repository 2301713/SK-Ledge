export type ReportPeriodPreset =
  | "monthly"
  | "quarterly"
  | "semi-annual"
  | "annual"
  | "custom";

export type PresetReportPeriod = Exclude<ReportPeriodPreset, "custom">;

export interface ReportDateRange {
  startDate: string;
  endDate: string;
}

/** Calendar fields used to build a preset period. */
export interface ReportPeriodCalendar {
  year: number;
  /** 1-12 */
  month: number;
  /** 1-4 */
  quarter: number;
  /** 1 = January-June, 2 = July-December */
  half: number;
}

export const REPORT_PERIOD_OPTIONS: readonly {
  value: ReportPeriodPreset;
  label: string;
}[] = [
  { value: "monthly", label: "Monthly" },
  { value: "quarterly", label: "Quarterly" },
  { value: "semi-annual", label: "Semi-annual" },
  { value: "annual", label: "Annual" },
  { value: "custom", label: "Custom dates" },
];

export const MONTH_OPTIONS: readonly { value: number; label: string }[] = [
  { value: 1, label: "January" },
  { value: 2, label: "February" },
  { value: 3, label: "March" },
  { value: 4, label: "April" },
  { value: 5, label: "May" },
  { value: 6, label: "June" },
  { value: 7, label: "July" },
  { value: 8, label: "August" },
  { value: 9, label: "September" },
  { value: 10, label: "October" },
  { value: 11, label: "November" },
  { value: 12, label: "December" },
];

export const QUARTER_OPTIONS: readonly { value: number; label: string }[] = [
  { value: 1, label: "Q1 (January-March)" },
  { value: 2, label: "Q2 (April-June)" },
  { value: 3, label: "Q3 (July-September)" },
  { value: 4, label: "Q4 (October-December)" },
];

export const HALF_YEAR_OPTIONS: readonly { value: number; label: string }[] = [
  { value: 1, label: "January-June" },
  { value: 2, label: "July-December" },
];

const MANILA_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Manila",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MIN_YEAR = 1000;
const MAX_YEAR = 9999;

/** True only for a real calendar date in YYYY-MM-DD form. */
export function isValidReportDate(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_DATE_RE.test(value)) {
    return false;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

/** Custom ranges must use real dates, with the start date not after the end. */
export function isValidCustomRange(
  startDate: string,
  endDate: string,
): boolean {
  return (
    isValidReportDate(startDate) &&
    isValidReportDate(endDate) &&
    startDate <= endDate
  );
}

/** Today's calendar date and calendar fields in Asia/Manila. */
export function manilaCalendarToday(now: Date = new Date()): {
  today: string;
  year: number;
  month: number;
} {
  const today = MANILA_DATE.format(now);
  if (!isValidReportDate(today)) {
    throw new RangeError("Could not read the current calendar date.");
  }

  const [year, month] = today.split("-").map(Number);
  return { today, year, month };
}

/** Default custom range: first day of the current Manila month through today. */
export function defaultCustomRange(now: Date = new Date()): ReportDateRange {
  const { today, year, month } = manilaCalendarToday(now);
  return {
    startDate: `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-01`,
    endDate: today,
  };
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function assertYear(year: number): void {
  if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) {
    throw new RangeError("Year must be a four-digit calendar year.");
  }
}

function assertInRange(
  value: number,
  min: number,
  max: number,
  label: string,
): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${label} must be a whole number from ${min} to ${max}.`);
  }
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Inclusive first-to-last day range for one calendar month. */
export function monthRange(year: number, month: number): ReportDateRange {
  assertYear(year);
  assertInRange(month, 1, 12, "Month");
  const lastDay = daysInMonth(year, month);
  return {
    startDate: `${year}-${pad2(month)}-01`,
    endDate: `${year}-${pad2(month)}-${pad2(lastDay)}`,
  };
}

/** Inclusive three-month range for calendar quarter 1-4. */
export function quarterRange(year: number, quarter: number): ReportDateRange {
  assertYear(year);
  assertInRange(quarter, 1, 4, "Quarter");
  const startMonth = (quarter - 1) * 3 + 1;
  const endMonth = quarter * 3;
  return {
    startDate: `${year}-${pad2(startMonth)}-01`,
    endDate: `${year}-${pad2(endMonth)}-${pad2(daysInMonth(year, endMonth))}`,
  };
}

/** Inclusive six-month range: 1 = January-June, 2 = July-December. */
export function halfYearRange(year: number, half: number): ReportDateRange {
  assertYear(year);
  assertInRange(half, 1, 2, "Half-year");
  const startMonth = half === 1 ? 1 : 7;
  const endMonth = half === 1 ? 6 : 12;
  return {
    startDate: `${year}-${pad2(startMonth)}-01`,
    endDate: `${year}-${pad2(endMonth)}-${pad2(daysInMonth(year, endMonth))}`,
  };
}

/** Inclusive January 1 through December 31 range for one calendar year. */
export function yearRange(year: number): ReportDateRange {
  assertYear(year);
  return {
    startDate: `${year}-01-01`,
    endDate: `${year}-12-31`,
  };
}

/** Builds the inclusive date range for a preset using its calendar selection. */
export function presetDateRange(
  preset: PresetReportPeriod,
  calendar: ReportPeriodCalendar,
): ReportDateRange {
  switch (preset) {
    case "monthly":
      return monthRange(calendar.year, calendar.month);
    case "quarterly":
      return quarterRange(calendar.year, calendar.quarter);
    case "semi-annual":
      return halfYearRange(calendar.year, calendar.half);
    case "annual":
      return yearRange(calendar.year);
  }
}

/** Selects annual or custom dates without inventing another preset. */
export function resolveReportDateRange(
  preset: ReportPeriodPreset,
  calendar: ReportPeriodCalendar,
  customRange: ReportDateRange,
): ReportDateRange {
  return preset === "custom"
    ? { startDate: customRange.startDate, endDate: customRange.endDate }
    : presetDateRange(preset, calendar);
}
