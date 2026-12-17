import { describe, expect, it } from "vitest";
import {
  GENERATED_REPORT_DOCUMENT_KIND,
  hasPdfSignature,
  isRealIsoDate,
  isReportKind,
  reportArchiveWriteError,
  validateReportArchivePdf,
  validateReportArchivePeriod,
} from "./reportArchive";

function pdf(contents: BlobPart[] = ["%PDF-1.4 bytes"], name = "report.pdf") {
  return new File(contents, name, { type: "application/pdf" });
}

describe("report archive validation", () => {
  it("accepts only the supported report kinds", () => {
    expect(isReportKind("liquidation")).toBe(true);
    expect(isReportKind("financial-summary")).toBe(true);
    expect(isReportKind("liquidation-report")).toBe(false);
    expect(isReportKind("")).toBe(false);
  });

  it("accepts only real calendar dates", () => {
    expect(isRealIsoDate("2026-02-28")).toBe(true);
    expect(isRealIsoDate("2026-02-30")).toBe(false);
    expect(isRealIsoDate("2026-13-01")).toBe(false);
    expect(isRealIsoDate("02/28/2026")).toBe(false);
  });

  it("validates that the period end is not before the start", () => {
    expect(validateReportArchivePeriod("2026-01-01", "2026-03-31")).toEqual({
      periodStart: "2026-01-01",
      periodEnd: "2026-03-31",
    });
    expect(validateReportArchivePeriod("2026-03-31", "2026-01-01")).toEqual({
      error: "The period end date cannot be earlier than the period start date.",
    });
    expect(validateReportArchivePeriod("not-a-date", "2026-01-01")).toMatchObject(
      { error: expect.stringContaining("start date") },
    );
    expect(validateReportArchivePeriod("2026-01-01", "2026-02-31")).toMatchObject(
      { error: expect.stringContaining("end date") },
    );
  });

  it("accepts only a non-empty PDF up to 10 MB", () => {
    expect(validateReportArchivePdf(pdf())).toBeNull();
    expect(validateReportArchivePdf(pdf(["x"], ""))).toContain("file name");
    expect(validateReportArchivePdf(pdf([]))).toContain("empty");
    expect(
      validateReportArchivePdf(
        new File(["bytes"], "report.pdf", { type: "image/png" }),
      ),
    ).toContain("Only generated PDF");
    const tooBig = new File(
      [new Uint8Array(10 * 1024 * 1024 + 1)],
      "report.pdf",
      { type: "application/pdf" },
    );
    expect(validateReportArchivePdf(tooBig)).toContain("10 MB");
  });

  it("checks the PDF signature", () => {
    expect(hasPdfSignature(new TextEncoder().encode("%PDF-1.7"))).toBe(true);
    expect(hasPdfSignature(new TextEncoder().encode("<html>"))).toBe(false);
    expect(hasPdfSignature(new TextEncoder().encode("%PDF"))).toBe(false);
  });

  it("maps database errors to explicit responses", () => {
    expect(
      reportArchiveWriteError({
        message: "REPORT_ARCHIVE_ACTOR_NOT_AUTHORIZED",
      }),
    ).toEqual({
      error:
        "Forbidden. Only an approved SK Chairperson or SK Treasurer may archive reports.",
      status: 403,
    });
    expect(
      reportArchiveWriteError({
        message: "REPORT_ARCHIVE_LINK_BARANGAY_MISMATCH",
      }),
    ).toMatchObject({ status: 403 });
    expect(
      reportArchiveWriteError({ message: "REPORT_ARCHIVE_LINK_NOT_SOURCE" }),
    ).toMatchObject({ status: 400 });
    expect(reportArchiveWriteError({ code: "23505" })).toMatchObject({
      status: 409,
    });
    expect(reportArchiveWriteError({ code: "XX000" })).toEqual({
      error: "Failed to save the archived report.",
      status: 500,
    });
  });

  it("uses a distinct document kind for generated reports", () => {
    expect(GENERATED_REPORT_DOCUMENT_KIND).toBe("generated_report");
  });
});
