import { describe, expect, it } from "vitest";
import {
  manilaToday,
  receivedFundWriteError,
  sumReceivedFundAmounts,
  validateReceivedFundPayload,
} from "./receivedFunds";

const TODAY = "2026-12-16";
const PPA_ID = "22222222-2222-4222-8222-222222222222";

const validPayload = {
  received_date: "2026-12-15",
  source: "Barangay council fund release",
  amount: "25,000.50",
  project_id: "7",
  abyip_ppa_id: PPA_ID,
};

describe("validateReceivedFundPayload", () => {
  it("accepts a valid entry and converts the amount to centavos", () => {
    const result = validateReceivedFundPayload(validPayload, { today: TODAY });

    expect(result).toEqual({
      value: {
        received_date: "2026-12-15",
        source: "Barangay council fund release",
        amount_centavos: 2_500_050,
        project_id: 7,
        abyip_ppa_id: PPA_ID,
      },
    });
  });

  it("allows optional links to be omitted or blank", () => {
    const result = validateReceivedFundPayload(
      {
        ...validPayload,
        project_id: "",
        abyip_ppa_id: "",
      },
      { today: TODAY },
    );

    expect(result).toMatchObject({
      value: {
        project_id: null,
        abyip_ppa_id: null,
      },
    });
  });

  it("accepts a numeric amount value", () => {
    const result = validateReceivedFundPayload(
      { ...validPayload, amount: 1500.25 },
      { today: TODAY },
    );

    expect(result).toMatchObject({ value: { amount_centavos: 150_025 } });
  });

  it("rejects a missing, malformed, impossible, or future received date", () => {
    for (const received_date of [
      "",
      "12/15/2026",
      "2026-02-30",
      "2026-12-17",
    ]) {
      const result = validateReceivedFundPayload(
        { ...validPayload, received_date },
        { today: TODAY },
      );
      expect(result).toHaveProperty("error");
    }
  });

  it("rejects an empty or too-long source", () => {
    expect(
      validateReceivedFundPayload(
        { ...validPayload, source: "   " },
        { today: TODAY },
      ),
    ).toEqual({ error: "The source of the funds is required." });

    expect(
      validateReceivedFundPayload(
        { ...validPayload, source: "x".repeat(501) },
        { today: TODAY },
      ),
    ).toHaveProperty("error", expect.stringContaining("500"));
  });

  it.each(["", "0", "-1", "abc", "1.234", "Infinity", "NaN"])(
    "rejects the invalid amount %s",
    (amount) => {
      const result = validateReceivedFundPayload(
        { ...validPayload, amount },
        { today: TODAY },
      );
      expect(result).toHaveProperty("error");
    },
  );

  it.each(["0", "-1", "abc", "1.5"])(
    "rejects the invalid project reference %s",
    (project_id) => {
      const result = validateReceivedFundPayload(
        { ...validPayload, project_id },
        { today: TODAY },
      );
      expect(result).toEqual({
        error: "Related project reference must be a positive whole number.",
      });
    },
  );

  it("rejects an invalid ABYIP PPA reference", () => {
    const result = validateReceivedFundPayload(
      { ...validPayload, abyip_ppa_id: "not-a-plan-id" },
      { today: TODAY },
    );
    expect(result).toEqual({
      error: "Related ABYIP PPA reference must be a valid plan reference.",
    });
  });
});

describe("manilaToday", () => {
  it("uses the Philippine calendar date", () => {
    expect(manilaToday(new Date("2026-12-16T16:30:00.000Z"))).toBe("2026-12-17");
  });
});

describe("sumReceivedFundAmounts", () => {
  it("totals only positive finite centavo amounts", () => {
    expect(
      sumReceivedFundAmounts([
        { amount_centavos: 125_000 },
        { amount_centavos: "75050" },
        { amount_centavos: 0 },
        { amount_centavos: -100 },
        { amount_centavos: "not-a-number" },
      ]),
    ).toBe(200_050);
  });
});

describe("receivedFundWriteError", () => {
  it("maps validation and trigger errors to clear responses", () => {
    expect(
      receivedFundWriteError({
        code: "P0001",
        message: "RECEIVED_FUND_DATE_IN_FUTURE",
      }),
    ).toEqual({
      error: "The received date cannot be in the future.",
      status: 400,
    });

    expect(
      receivedFundWriteError({
        code: "P0001",
        message: "RECEIVED_FUND_PROJECT_BARANGAY_MISMATCH",
      }),
    ).toMatchObject({ status: 403 });

    expect(
      receivedFundWriteError({
        code: "P0001",
        message: "RECEIVED_FUND_RECORDER_NOT_AUTHORIZED",
      }),
    ).toMatchObject({ status: 403 });

    expect(receivedFundWriteError({ code: "23514" })).toMatchObject({
      status: 400,
    });
    expect(receivedFundWriteError({ code: "23503" })).toMatchObject({
      status: 400,
    });
    expect(receivedFundWriteError({ code: "23505" })).toMatchObject({
      status: 409,
    });
    expect(receivedFundWriteError({ code: "XX000" })).toEqual({
      error: "Failed to save the received-fund record.",
      status: 500,
    });
  });
});
