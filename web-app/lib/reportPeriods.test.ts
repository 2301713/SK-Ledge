import { describe, expect, it } from "vitest";
import {
  defaultCustomRange,
  halfYearRange,
  isValidCustomRange,
  isValidReportDate,
  manilaCalendarToday,
  monthRange,
  presetDateRange,
  quarterRange,
  resolveReportDateRange,
  yearRange,
  type ReportPeriodCalendar,
} from "./reportPeriods";

const calendar: ReportPeriodCalendar = {
  year: 2026,
  month: 3,
  quarter: 1,
  half: 1,
};

describe("monthRange", () => {
  it("covers the exact first and last day of each month", () => {
    expect(monthRange(2026, 1)).toEqual({
      startDate: "2026-01-01",
      endDate: "2026-01-31",
    });
    expect(monthRange(2026, 4)).toEqual({
      startDate: "2026-04-01",
      endDate: "2026-04-30",
    });
    expect(monthRange(2026, 12)).toEqual({
      startDate: "2026-12-01",
      endDate: "2026-12-31",
    });
  });

  it("handles leap-year and non-leap-year February", () => {
    expect(monthRange(2024, 2)).toEqual({
      startDate: "2024-02-01",
      endDate: "2024-02-29",
    });
    expect(monthRange(2025, 2)).toEqual({
      startDate: "2025-02-01",
      endDate: "2025-02-28",
    });
    expect(monthRange(2000, 2).endDate).toBe("2000-02-29");
    expect(monthRange(2100, 2).endDate).toBe("2100-02-28");
  });
});

describe("quarterRange", () => {
  it("covers all four calendar quarters", () => {
    expect(quarterRange(2026, 1)).toEqual({
      startDate: "2026-01-01",
      endDate: "2026-03-31",
    });
    expect(quarterRange(2026, 2)).toEqual({
      startDate: "2026-04-01",
      endDate: "2026-06-30",
    });
    expect(quarterRange(2026, 3)).toEqual({
      startDate: "2026-07-01",
      endDate: "2026-09-30",
    });
    expect(quarterRange(2026, 4)).toEqual({
      startDate: "2026-10-01",
      endDate: "2026-12-31",
    });
  });

  it("handles leap-year and quarter/year transitions", () => {
    expect(quarterRange(2024, 1)).toEqual({
      startDate: "2024-01-01",
      endDate: "2024-03-31",
    });
    expect(quarterRange(2026, 4).endDate).toBe("2026-12-31");
    expect(quarterRange(2027, 1).startDate).toBe("2027-01-01");
  });
});

describe("halfYearRange", () => {
  it("covers January-June and July-December", () => {
    expect(halfYearRange(2024, 1)).toEqual({
      startDate: "2024-01-01",
      endDate: "2024-06-30",
    });
    expect(halfYearRange(2024, 2)).toEqual({
      startDate: "2024-07-01",
      endDate: "2024-12-31",
    });
    expect(halfYearRange(2025, 1).endDate).toBe("2025-06-30");
    expect(halfYearRange(2027, 2)).toEqual({
      startDate: "2027-07-01",
      endDate: "2027-12-31",
    });
  });
});

describe("yearRange", () => {
  it("covers January 1 through December 31", () => {
    expect(yearRange(2024)).toEqual({
      startDate: "2024-01-01",
      endDate: "2024-12-31",
    });
    expect(yearRange(2026)).toEqual({
      startDate: "2026-01-01",
      endDate: "2026-12-31",
    });
  });
});

describe("presetDateRange and resolveReportDateRange", () => {
  it("uses the selected calendar fields for each preset", () => {
    expect(presetDateRange("monthly", calendar)).toEqual(
      monthRange(2026, 3),
    );
    expect(presetDateRange("quarterly", calendar)).toEqual(
      quarterRange(2026, 1),
    );
    expect(presetDateRange("semi-annual", calendar)).toEqual(
      halfYearRange(2026, 1),
    );
    expect(presetDateRange("annual", calendar)).toEqual(yearRange(2026));
  });

  it("returns the custom range unchanged for custom mode", () => {
    const custom = { startDate: "2025-03-01", endDate: "2025-03-15" };
    expect(resolveReportDateRange("custom", calendar, custom)).toEqual(custom);
    expect(resolveReportDateRange("quarterly", calendar, custom)).toEqual(
      quarterRange(2026, 1),
    );
  });
});

describe("Manila calendar convention", () => {
  it("uses the Manila date around the UTC year boundary", () => {
    expect(
      manilaCalendarToday(new Date("2026-12-31T15:59:59.000Z")),
    ).toEqual({
      today: "2026-12-31",
      year: 2026,
      month: 12,
    });
    expect(
      manilaCalendarToday(new Date("2026-12-31T16:00:00.000Z")),
    ).toEqual({
      today: "2027-01-01",
      year: 2027,
      month: 1,
    });
  });

  it("builds the default custom range from the Manila month", () => {
    expect(defaultCustomRange(new Date("2027-01-31T16:30:00.000Z"))).toEqual({
      startDate: "2027-02-01",
      endDate: "2027-02-01",
    });
    expect(defaultCustomRange(new Date("2024-02-29T12:00:00.000Z"))).toEqual({
      startDate: "2024-02-01",
      endDate: "2024-02-29",
    });
  });
});

describe("custom range validation", () => {
  it("accepts ordered real dates and a single-day range", () => {
    expect(isValidReportDate("2024-02-29")).toBe(true);
    expect(isValidReportDate("2025-02-29")).toBe(false);
    expect(isValidCustomRange("2026-01-01", "2026-01-31")).toBe(true);
    expect(isValidCustomRange("2026-01-01", "2026-01-01")).toBe(true);
  });

  it("rejects reversed, missing, malformed, or impossible dates", () => {
    expect(isValidCustomRange("2026-02-01", "2026-01-31")).toBe(false);
    expect(isValidCustomRange("", "2026-01-31")).toBe(false);
    expect(isValidCustomRange("2026-02-30", "2026-03-01")).toBe(false);
    expect(isValidCustomRange("2026-1-1", "2026-01-31")).toBe(false);
  });
});

describe("invalid selections", () => {
  it("rejects out-of-range calendar fields", () => {
    expect(() => monthRange(2026, 0)).toThrow(RangeError);
    expect(() => monthRange(2026, 13)).toThrow(RangeError);
    expect(() => quarterRange(2026, 0)).toThrow(RangeError);
    expect(() => quarterRange(2026, 5)).toThrow(RangeError);
    expect(() => halfYearRange(2026, 0)).toThrow(RangeError);
    expect(() => halfYearRange(2026, 3)).toThrow(RangeError);
    expect(() => yearRange(999)).toThrow(RangeError);
    expect(() => yearRange(2026.5)).toThrow(RangeError);
  });
});
