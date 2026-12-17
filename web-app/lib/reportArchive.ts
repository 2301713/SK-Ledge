import { RECEIPT_MAX_BYTES } from "./receipts";
import { REPORT_KINDS, type ReportKind } from "./reports";

/** documents.document_kind for an SK-Ledge generated report stored in the vault. */
export const GENERATED_REPORT_DOCUMENT_KIND = "generated_report";

/** Approved SK officials who may archive a generated report for their barangay. */
export const REPORT_ARCHIVE_WRITE_ROLES = [
  "SK_Chairperson",
  "SK_Treasurer",
] as const;

/** Approved roles that may view archived reports across barangays. */
export const REPORT_ARCHIVE_OVERSIGHT_ROLES = [
  "Admin",
  "COA",
  "SK_Federation",
] as const;

/** Approved roles that may view archived reports for their own barangay. */
export const REPORT_ARCHIVE_BARANGAY_ROLES = [
  "SK_Chairperson",
  "SK_Treasurer",
] as const;

/** Approved roles that may list or open archived reports. */
export const REPORT_ARCHIVE_VIEW_ROLES = [
  ...REPORT_ARCHIVE_OVERSIGHT_ROLES,
  ...REPORT_ARCHIVE_BARANGAY_ROLES,
] as const;

export const REPORT_ARCHIVE_MAX_LINKS = 200;

const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-

export function isReportKind(value: unknown): value is ReportKind {
  return (
    typeof value === "string" &&
    (REPORT_KINDS as readonly string[]).includes(value)
  );
}

/** True only for a real calendar date in YYYY-MM-DD form. */
export function isRealIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

export function validateReportArchivePeriod(
  start: unknown,
  end: unknown,
): { error: string } | { periodStart: string; periodEnd: string } {
  if (!isRealIsoDate(start)) {
    return {
      error: "Invalid period start date. Use a real YYYY-MM-DD date.",
    };
  }

  if (!isRealIsoDate(end)) {
    return {
      error: "Invalid period end date. Use a real YYYY-MM-DD date.",
    };
  }

  if (end < start) {
    return {
      error: "The period end date cannot be earlier than the period start date.",
    };
  }

  return { periodStart: start, periodEnd: end };
}

/** Returns a user-facing error, or null when the generated PDF is acceptable. */
export function validateReportArchivePdf(file: File): string | null {
  if (!file.name.trim()) {
    return "The report file name is missing.";
  }

  if (file.size === 0) {
    return "The report PDF is empty.";
  }

  if (file.size > RECEIPT_MAX_BYTES) {
    return "The report PDF is larger than 10 MB.";
  }

  if (file.type !== "application/pdf") {
    return "Only generated PDF reports can be archived.";
  }

  return null;
}

/** True when the bytes begin with the PDF signature. */
export function hasPdfSignature(bytes: Uint8Array): boolean {
  if (bytes.length < PDF_SIGNATURE.length) return false;
  return PDF_SIGNATURE.every((byte, index) => bytes[index] === byte);
}

export function reportArchiveWriteError(error: {
  code?: string;
  message?: string;
}): { error: string; status: number } {
  const message = error.message ?? "";

  if (message.includes("REPORT_ARCHIVE_INVALID_REQUEST")) {
    return { error: "Invalid report archive request.", status: 400 };
  }
  if (message.includes("REPORT_ARCHIVE_INVALID_PERIOD")) {
    return { error: "The reporting period is not valid.", status: 400 };
  }
  if (message.includes("REPORT_ARCHIVE_ACTOR_NOT_AUTHORIZED")) {
    return {
      error:
        "Forbidden. Only an approved SK Chairperson or SK Treasurer may archive reports.",
      status: 403,
    };
  }
  if (message.includes("REPORT_ARCHIVE_INVALID_FILE")) {
    return {
      error: "The report PDF details are not valid. Try again.",
      status: 400,
    };
  }
  if (message.includes("REPORT_ARCHIVE_INVALID_STORAGE_PATH")) {
    return {
      error: "The report file path is not valid for the uploader.",
      status: 400,
    };
  }
  if (
    message.includes("REPORT_ARCHIVE_LINK_TARGET_NOT_FOUND") ||
    message.includes("REPORT_ARCHIVE_LINK_INVALID")
  ) {
    return {
      error: "A linked project or expense was not found.",
      status: 400,
    };
  }
  if (message.includes("REPORT_ARCHIVE_LINK_BARANGAY_MISMATCH")) {
    return {
      error:
        "Forbidden. A linked project or expense belongs to another barangay.",
      status: 403,
    };
  }
  if (message.includes("REPORT_ARCHIVE_LINK_NOT_SOURCE")) {
    return {
      error:
        "A linked project or expense is not a source record of this report.",
      status: 400,
    };
  }
  if (message.includes("REPORT_ARCHIVE_IMMUTABLE")) {
    return {
      error: "Saved report archives cannot be changed or removed.",
      status: 409,
    };
  }

  if (error.code === "23505") {
    return {
      error: "This report file was already archived. Try again.",
      status: 409,
    };
  }
  if (error.code === "23514") {
    return {
      error: "One or more report archive fields are not valid. Try again.",
      status: 400,
    };
  }
  if (error.code === "23503") {
    return {
      error: "The uploader profile or a linked record was not found.",
      status: 400,
    };
  }

  return { error: "Failed to save the archived report.", status: 500 };
}
