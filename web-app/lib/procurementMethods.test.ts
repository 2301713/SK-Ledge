import { describe, expect, it } from "vitest";
import {
  parseProcurementDocumentTypes,
  procurementMethodWriteError,
  validateProcurementDocumentSet,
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
        activity_type: null,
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
        activity_type: null,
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

  it("accepts only the explicit Direct Acquisition — Purchase of Goods type", () => {
    expect(
      validateProcurementMethodPayload({
        project_id: 7,
        method_description: "Purchase of goods",
        activity_type: "direct_acquisition_goods",
      }),
    ).toEqual({
      value: {
        project_id: 7,
        method_description: "Purchase of goods",
        activity_type: "direct_acquisition_goods",
        bid_id: null,
        award_id: null,
      },
    });

    expect(
      validateProcurementMethodPayload({
        project_id: 7,
        method_description: "Purchase of goods",
        activity_type: "direct-acquisition-goods",
      }),
    ).toEqual({ error: "The procurement activity type is not valid." });

    expect(
      validateProcurementMethodPayload({
        project_id: 7,
        method_description: "Purchase of goods",
        activity_type: 12,
      }),
    ).toEqual({ error: "Procurement activity type must be text." });
  });
});

describe("supplier document type validation", () => {
  it("parses known supplier types and blank generic values", () => {
    expect(
      parseProcurementDocumentTypes([
        "business_permit",
        " dti_registration ",
        "cor",
        "",
        null,
      ]),
    ).toEqual({
      value: ["business_permit", "dti_registration", "cor", null, null],
    });
  });

  it("rejects an invalid supplier document type", () => {
    const result = parseProcurementDocumentTypes(["philgeps"]);
    expect(result).toEqual({
      error:
        "The supplier document type is not valid. Choose Business Permit, DTI Registration, or Certificate of Registration (COR).",
    });
  });

  it("requires all three supplier documents for direct acquisition purchases", () => {
    expect(
      validateProcurementDocumentSet("direct_acquisition_goods", [
        "business_permit",
        "dti_registration",
        "cor",
        null,
      ]),
    ).toBeNull();

    expect(
      validateProcurementDocumentSet("direct_acquisition_goods", [
        "business_permit",
        "dti_registration",
        null,
      ]),
    ).toEqual({
      error:
        "Attach all required supplier documents for this purchase: Certificate of Registration (COR) missing.",
    });
  });

  it("rejects duplicate or non-direct supplier document types", () => {
    expect(
      validateProcurementDocumentSet("direct_acquisition_goods", [
        "business_permit",
        "business_permit",
        "dti_registration",
        "cor",
      ]),
    ).toEqual({
      error: "Attach only one Business Permit file for this purchase.",
    });

    expect(
      validateProcurementDocumentSet(null, ["business_permit"]),
    ).toEqual({
      error:
        "Supplier document types apply only to Direct Acquisition — Purchase of Goods.",
    });

    expect(validateProcurementDocumentSet(null, [null, null])).toBeNull();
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

    expect(
      procurementMethodWriteError({
        message: "PROCUREMENT_METHOD_REQUIRED_DOCUMENTS_MISSING",
      }),
    ).toEqual({
      error:
        "Attach the Business Permit, DTI Registration, and Certificate of Registration (COR) for this purchase.",
      status: 400,
    });

    expect(
      procurementMethodWriteError({
        message: "PROCUREMENT_METHOD_SUPPLIER_DOCUMENTS_NOT_ALLOWED",
      }),
    ).toEqual({
      error:
        "Supplier document types apply only to Direct Acquisition — Purchase of Goods.",
      status: 400,
    });
  });

  it("maps conflict and generic database errors", () => {
    expect(procurementMethodWriteError({ code: "23505" })).toEqual({
      error:
        "A conflicting procurement record blocked the save. Existing records were not changed; try again.",
      status: 409,
    });

    expect(procurementMethodWriteError({ code: "XX000" })).toEqual({
      error: "Failed to save the procurement method record.",
      status: 500,
    });
  });
});
