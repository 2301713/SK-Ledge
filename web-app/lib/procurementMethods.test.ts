import { describe, expect, it } from "vitest";
import {
  procurementMethodWriteError,
  validateProcurementMethodPayload,
} from "@/lib/procurementMethods";

const BID_ID = "11111111-1111-4111-8111-111111111111";
const AWARD_ID = "22222222-2222-4222-8222-222222222222";

describe("validateProcurementMethodPayload", () => {
  it("accepts a non-bidding method with no bid or award link", () => {
    const result = validateProcurementMethodPayload({
      project_id: "7",
      method_description: "  Small value procurement  ",
    });

    expect(result).toEqual({
      value: {
        project_id: 7,
        method_description: "Small value procurement",
        bid_id: null,
        award_id: null,
      },
    });
  });

  it("accepts a bidding-linked method with bid and award references", () => {
    const result = validateProcurementMethodPayload({
      project_id: 7,
      method_description: "Public bidding",
      bid_id: BID_ID,
      award_id: AWARD_ID,
    });

    expect(result).toEqual({
      value: {
        project_id: 7,
        method_description: "Public bidding",
        bid_id: BID_ID,
        award_id: AWARD_ID,
      },
    });
  });

  it("rejects a missing or invalid project reference", () => {
    expect(
      validateProcurementMethodPayload({
        project_id: "",
        method_description: "Direct purchase",
      }),
    ).toEqual({ error: "A valid project reference is required." });

    expect(
      validateProcurementMethodPayload({
        project_id: "seven",
        method_description: "Direct purchase",
      }),
    ).toEqual({ error: "A valid project reference is required." });

    expect(
      validateProcurementMethodPayload({
        project_id: 0,
        method_description: "Direct purchase",
      }),
    ).toEqual({ error: "A valid project reference is required." });
  });

  it("requires a method description and enforces the length limit", () => {
    expect(
      validateProcurementMethodPayload({
        project_id: 7,
        method_description: "   ",
      }),
    ).toEqual({ error: "A procurement method description is required." });

    expect(
      validateProcurementMethodPayload({
        project_id: 7,
        method_description: "x".repeat(1001),
      }),
    ).toEqual({
      error:
        "The procurement method description must be 1000 characters or fewer.",
    });

    expect(
      validateProcurementMethodPayload({
        project_id: 7,
        method_description: 12,
      }),
    ).toEqual({ error: "Procurement method must be text." });
  });

  it("rejects malformed bid and award references", () => {
    expect(
      validateProcurementMethodPayload({
        project_id: 7,
        method_description: "Public bidding",
        bid_id: "bid-1",
      }),
    ).toEqual({ error: "The bid reference is not valid." });

    expect(
      validateProcurementMethodPayload({
        project_id: 7,
        method_description: "Public bidding",
        award_id: "award-1",
      }),
    ).toEqual({ error: "The award reference is not valid." });
  });

  it("rejects control characters in the method description", () => {
    expect(
      validateProcurementMethodPayload({
        project_id: 7,
        method_description: "Public\u0000bidding",
      }),
    ).toEqual({
      error:
        "The procurement method description must not contain control characters.",
    });
  });
});

describe("procurementMethodWriteError", () => {
  it("maps link and authorization database errors to clear responses", () => {
    expect(
      procurementMethodWriteError({
        message: "PROCUREMENT_METHOD_PROJECT_BARANGAY_MISMATCH",
      }),
    ).toEqual({
      error:
        "You may only record a procurement method for a project in your own barangay.",
      status: 403,
    });

    expect(
      procurementMethodWriteError({
        message: "PROCUREMENT_METHOD_BID_PROJECT_MISMATCH",
      }),
    ).toEqual({
      error: "The selected bid does not belong to this project.",
      status: 400,
    });

    expect(
      procurementMethodWriteError({
        message: "PROCUREMENT_METHOD_RECORDER_NOT_AUTHORIZED",
      }),
    ).toEqual({
      error:
        "Forbidden. Only an approved SK Chairperson may record a procurement method.",
      status: 403,
    });
  });

  it("maps duplicate and generic database errors", () => {
    expect(procurementMethodWriteError({ code: "23505" })).toEqual({
      error:
        "A procurement method was already recorded for this project. Existing records cannot be replaced.",
      status: 409,
    });

    expect(procurementMethodWriteError({ code: "XX000" })).toEqual({
      error: "Failed to save the procurement method record.",
      status: 500,
    });
  });
});
