import { describe, expect, it } from "vitest";
import {
  budgetEvidenceWriteError,
  validateBudgetEvidenceTarget,
  validateBudgetEvidenceUpload,
} from "@/lib/budgetEvidence";

const PPA_ID = "11111111-1111-4111-8111-111111111111";
const ALLOCATION_ID = "22222222-2222-4222-8222-222222222222";
const CONTRACT = "0x" + "1".repeat(40);
const TX_HASH = "0x" + "a".repeat(64);

describe("validateBudgetEvidenceTarget", () => {
  it("accepts abyip and allocation targets with a UUID", () => {
    expect(
      validateBudgetEvidenceTarget({ parent_type: "abyip", parent_id: PPA_ID }),
    ).toEqual({ value: { parent_type: "abyip", parent_id: PPA_ID } });

    expect(
      validateBudgetEvidenceTarget({
        parent_type: "allocation",
        parent_id: ALLOCATION_ID,
      }),
    ).toEqual({
      value: { parent_type: "allocation", parent_id: ALLOCATION_ID },
    });
  });

  it("rejects unknown parent types and malformed ids", () => {
    const badType = validateBudgetEvidenceTarget({
      parent_type: "expense",
      parent_id: PPA_ID,
    });
    expect("error" in badType && badType.error).toContain(
      "Invalid parent record type",
    );

    const badId = validateBudgetEvidenceTarget({
      parent_type: "abyip",
      parent_id: "abc",
    });
    expect("error" in badId && badId.error).toContain(
      "valid parent record reference",
    );
  });
});

describe("validateBudgetEvidenceUpload", () => {
  it("accepts ABYIP evidence with an optional trimmed label", () => {
    const result = validateBudgetEvidenceUpload({
      parent_type: "abyip",
      parent_id: PPA_ID,
      label: "  Approved ABYIP page  ",
    });

    expect(result).toEqual({
      value: {
        parent_type: "abyip",
        parent_id: PPA_ID,
        label: "Approved ABYIP page",
        contract_address: null,
        blockchain_tx_hash: null,
        blockchain_record_id: null,
      },
    });
  });

  it("rejects ledger fields on ABYIP evidence and overlong labels", () => {
    const ledgerField = validateBudgetEvidenceUpload({
      parent_type: "abyip",
      parent_id: PPA_ID,
      blockchain_tx_hash: TX_HASH,
    });
    expect("error" in ledgerField && ledgerField.error).toContain(
      "only valid for allocation evidence",
    );

    const longLabel = validateBudgetEvidenceUpload({
      parent_type: "abyip",
      parent_id: PPA_ID,
      label: "x".repeat(201),
    });
    expect("error" in longLabel && longLabel.error).toContain(
      "200 characters or fewer",
    );
  });

  it("requires valid allocation ledger identity", () => {
    const result = validateBudgetEvidenceUpload({
      parent_type: "allocation",
      parent_id: ALLOCATION_ID,
      contract_address: CONTRACT,
      blockchain_tx_hash: TX_HASH.toUpperCase().replace("0X", "0x"),
      blockchain_record_id: "42",
      label: "",
    });

    expect(result).toEqual({
      value: {
        parent_type: "allocation",
        parent_id: ALLOCATION_ID,
        label: null,
        contract_address: CONTRACT,
        blockchain_tx_hash: TX_HASH,
        blockchain_record_id: 42,
      },
    });

    for (const overrides of [
      { contract_address: "not-an-address" },
      { blockchain_tx_hash: "0x123" },
      { blockchain_tx_hash: TX_HASH, blockchain_record_id: "0" },
      { blockchain_tx_hash: TX_HASH, blockchain_record_id: "abc" },
      { blockchain_tx_hash: TX_HASH, blockchain_record_id: "1.5" },
    ]) {
      const invalid = validateBudgetEvidenceUpload({
        parent_type: "allocation",
        parent_id: ALLOCATION_ID,
        contract_address: CONTRACT,
        blockchain_tx_hash: TX_HASH,
        blockchain_record_id: "42",
        ...overrides,
      });
      expect("error" in invalid).toBe(true);
    }
  });
});

describe("budgetEvidenceWriteError", () => {
  it.each([
    ["BUDGET_EVIDENCE_ACTOR_NOT_AUTHORIZED", 403],
    ["BUDGET_EVIDENCE_PARENT_BARANGAY_MISMATCH", 403],
    ["BUDGET_EVIDENCE_PARENT_NOT_FOUND", 400],
    ["BUDGET_EVIDENCE_ALLOCATION_UNVERIFIED", 400],
    ["BUDGET_EVIDENCE_INVALID_STORAGE_PATH", 400],
    ["BUDGET_EVIDENCE_INVALID_DOCUMENTS", 400],
  ])("maps %s to status %i", (message, status) => {
    expect(budgetEvidenceWriteError({ message }).status).toBe(status);
  });

  it("maps duplicate and constraint errors", () => {
    expect(budgetEvidenceWriteError({ code: "23505" }).status).toBe(409);
    expect(budgetEvidenceWriteError({ code: "23514" }).status).toBe(400);
    expect(budgetEvidenceWriteError({ code: "23503" }).status).toBe(400);
    expect(budgetEvidenceWriteError({ code: "XX000" }).status).toBe(500);
  });
});
