import { describe, expect, it } from "vitest";
import {
  auditEvidenceWriteError,
  COA_AUDIT_SUPPORT_KIND,
  COA_AUDIT_SUPPORT_VIEW_ROLES,
} from "@/lib/auditEvidence";

describe("audit evidence helpers", () => {
  it("keeps the audit document kind distinct from receipt kinds", () => {
    expect(COA_AUDIT_SUPPORT_KIND).toBe("coa_audit_support");
    expect(COA_AUDIT_SUPPORT_KIND).not.toBe("receipt");
  });

  it("matches the existing expense_audits read policy roles", () => {
    expect([...COA_AUDIT_SUPPORT_VIEW_ROLES].sort()).toEqual(["Admin", "COA"]);
  });

  it.each([
    ["COA_AUDIT_SUPPORT_INVALID_REQUEST", 400],
    ["COA_AUDIT_SUPPORT_EXPENSE_NOT_FOUND", 404],
    ["COA_AUDIT_SUPPORT_EXPENSE_VOIDED", 409],
    ["COA_AUDIT_SUPPORT_REVIEW_NOT_FOUND", 400],
    ["COA_AUDIT_SUPPORT_EXPENSE_MISMATCH", 400],
    ["COA_AUDIT_SUPPORT_ACTOR_NOT_AUTHORIZED", 403],
    ["COA_AUDIT_SUPPORT_INVALID_STORAGE_PATH", 400],
    ["COA_AUDIT_SUPPORT_INVALID_DOCUMENTS", 400],
    ["COA_AUDIT_SUPPORT_IMMUTABLE", 409],
  ])("maps %s to status %i", (message, status) => {
    const mapped = auditEvidenceWriteError({ message });
    expect(mapped.status).toBe(status);
    expect(mapped.error.length).toBeGreaterThan(0);
  });

  it("maps common database errors and falls back for unknown errors", () => {
    expect(auditEvidenceWriteError({ code: "23505" }).status).toBe(409);
    expect(auditEvidenceWriteError({ code: "23514" }).status).toBe(400);
    expect(auditEvidenceWriteError({ code: "23503" }).status).toBe(400);
    expect(auditEvidenceWriteError({ code: "XX000" })).toEqual({
      error: "Failed to save the audit review documents.",
      status: 500,
    });
  });
});
