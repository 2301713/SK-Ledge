import { describe, expect, it } from "vitest";
import {
  bacRecommendationWriteError,
  isBidUuid,
  validateBacRecommendationPayload,
} from "@/lib/bidBacRecommendation";

describe("BAC recommendation payload validation", () => {
  it("accepts BAC attribution and optional remarks", () => {
    expect(
      validateBacRecommendationPayload({
        bac_author_name: "  Synthetic BAC Author  ",
        bac_author_role: "  BAC Chairperson ",
        recommendation_remarks: "  External summary  ",
      }),
    ).toEqual({
      value: {
        bacAuthorName: "Synthetic BAC Author",
        bacAuthorRole: "BAC Chairperson",
        recommendationRemarks: "External summary",
      },
    });
  });

  it("stores blank optional remarks as null", () => {
    expect(
      validateBacRecommendationPayload({
        bac_author_name: "Synthetic BAC Author",
        bac_author_role: "BAC Member",
        recommendation_remarks: "   ",
      }),
    ).toEqual({
      value: {
        bacAuthorName: "Synthetic BAC Author",
        bacAuthorRole: "BAC Member",
        recommendationRemarks: null,
      },
    });
  });

  it.each([
    ["missing author", { bac_author_name: "", bac_author_role: "BAC Chairperson" }],
    ["missing role", { bac_author_name: "Author", bac_author_role: "" }],
    [
      "author too long",
      { bac_author_name: "a".repeat(201), bac_author_role: "BAC Chairperson" },
    ],
    [
      "role too long",
      { bac_author_name: "Author", bac_author_role: "r".repeat(201) },
    ],
    [
      "remarks too long",
      {
        bac_author_name: "Author",
        bac_author_role: "BAC Chairperson",
        recommendation_remarks: "x".repeat(1001),
      },
    ],
    [
      "control characters",
      {
        bac_author_name: "Author\u0000",
        bac_author_role: "BAC Chairperson",
      },
    ],
  ])("rejects %s", (_label, payload) => {
    expect(validateBacRecommendationPayload(payload)).toHaveProperty("error");
  });

  it("validates bid UUID references", () => {
    expect(isBidUuid("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")).toBe(true);
    expect(isBidUuid("not-a-bid")).toBe(false);
  });
});

describe("BAC recommendation write error mapping", () => {
  it.each([
    ["BAC_RECOMMENDATION_RECORDER_NOT_AUTHORIZED", 403],
    ["BAC_RECOMMENDATION_BID_NOT_FOUND", 404],
    ["BAC_RECOMMENDATION_PROJECT_NOT_FOUND", 404],
    ["BAC_RECOMMENDATION_PROJECT_NOT_APPROVED", 409],
    ["BAC_RECOMMENDATION_BID_NOT_PENDING", 409],
    ["BAC_RECOMMENDATION_ALREADY_RECORDED", 409],
    ["BAC_RECOMMENDATION_BARANGAY_MISMATCH", 403],
    ["BAC_RECOMMENDATION_INVALID_STORAGE_PATH", 400],
    ["BAC_RECOMMENDATION_INVALID_FIELDS", 400],
    ["BAC_RECOMMENDATION_INVALID_DOCUMENT", 400],
  ])("maps %s to status %s", (message, status) => {
    expect(
      bacRecommendationWriteError({ code: "P0001", message }).status,
    ).toBe(status);
  });

  it("maps unique conflicts to 409 and unknown failures to 500", () => {
    expect(bacRecommendationWriteError({ code: "23505" }).status).toBe(409);
    expect(bacRecommendationWriteError({ code: "XX000" }).status).toBe(500);
  });
});
