import { describe, expect, it } from "vitest";
import {
  isProjectDecisionDocumentKind,
  isProjectLinkedDocumentKind,
  validateProjectDecisionPayload,
} from "./projectDecision";

const MINUTES_ID = "11111111-1111-4111-8111-111111111111";
const RESOLUTION_ID = "22222222-2222-4222-8222-222222222222";

const validPayload = {
  outcome: "Approved",
  meeting_date: "2026-12-01",
  resolution_number: "SK Resolution No. 2026-014",
  resolution_date: "2026-12-02",
  preparer_name: "Ana Reyes",
  preparer_role: "SK Secretary",
  chairperson_approval_date: "2026-12-03",
  approval_remarks: "Approved by the majority during the regular session.",
  minutes_document_id: MINUTES_ID,
  resolution_document_id: RESOLUTION_ID,
};

describe("document kind helpers", () => {
  it("recognizes decision and project-linked kinds", () => {
    expect(isProjectDecisionDocumentKind("meeting_minutes")).toBe(true);
    expect(isProjectDecisionDocumentKind("resolution")).toBe(true);
    expect(isProjectDecisionDocumentKind("project_approval")).toBe(false);
    expect(isProjectLinkedDocumentKind("project_approval")).toBe(true);
    expect(isProjectLinkedDocumentKind("receipt")).toBe(false);
  });
});

describe("validateProjectDecisionPayload", () => {
  it("accepts a complete approved decision", () => {
    const result = validateProjectDecisionPayload("approve", validPayload);

    expect(result).toMatchObject({
      value: {
        outcome: "Approved",
        meetingDate: "2026-12-01T00:00:00.000Z",
        resolutionNumber: "SK Resolution No. 2026-014",
        resolutionDate: "2026-12-02T00:00:00.000Z",
        preparerName: "Ana Reyes",
        preparerRole: "SK Secretary",
        chairpersonApprovedAt: "2026-12-03T00:00:00.000Z",
        remarks: "Approved by the majority during the regular session.",
        minutesDocumentId: MINUTES_ID,
        resolutionDocumentId: RESOLUTION_ID,
      },
    });
  });

  it("accepts a complete rejected decision", () => {
    const result = validateProjectDecisionPayload("reject", {
      ...validPayload,
      outcome: "Rejected",
      approval_remarks: undefined,
      rejection_reason: "The council deferred the proposal.",
    });

    expect(result).toMatchObject({
      value: {
        outcome: "Rejected",
        remarks: "The council deferred the proposal.",
      },
    });
  });

  it("rejects an outcome that does not match the action", () => {
    expect(
      validateProjectDecisionPayload("approve", {
        ...validPayload,
        outcome: "Rejected",
      }),
    ).toEqual({
      error: "The decision outcome does not match the submitted action.",
    });
  });

  it.each([
    ["meeting_date", "A valid meeting date is required."],
    ["resolution_date", "A valid resolution date is required."],
    ["chairperson_approval_date", "A valid Chairperson document-approval date is required."],
  ])("rejects a missing %s", (field, message) => {
    expect(
      validateProjectDecisionPayload("approve", {
        ...validPayload,
        [field]: "",
      }),
    ).toEqual({ error: message });
  });

  it("requires a resolution number", () => {
    expect(
      validateProjectDecisionPayload("approve", {
        ...validPayload,
        resolution_number: "   ",
      }),
    ).toMatchObject({ error: expect.stringContaining("resolution number") });
  });

  it("requires preparer name and role", () => {
    expect(
      validateProjectDecisionPayload("approve", {
        ...validPayload,
        preparer_name: "",
      }),
    ).toMatchObject({ error: expect.stringContaining("preparer name") });

    expect(
      validateProjectDecisionPayload("approve", {
        ...validPayload,
        preparer_role: "",
      }),
    ).toMatchObject({ error: expect.stringContaining("preparer role") });
  });

  it("requires remarks for the selected outcome", () => {
    expect(
      validateProjectDecisionPayload("approve", {
        ...validPayload,
        approval_remarks: "",
      }),
    ).toMatchObject({ error: expect.stringContaining("Decision remarks") });

    expect(
      validateProjectDecisionPayload("reject", {
        ...validPayload,
        outcome: "Rejected",
        rejection_reason: "",
      }),
    ).toMatchObject({ error: expect.stringContaining("rejection reason") });
  });

  it("requires two different valid document references", () => {
    expect(
      validateProjectDecisionPayload("approve", {
        ...validPayload,
        minutes_document_id: "not-a-uuid",
      }),
    ).toMatchObject({ error: expect.stringContaining("minutes document") });

    expect(
      validateProjectDecisionPayload("approve", {
        ...validPayload,
        resolution_document_id: "",
      }),
    ).toMatchObject({ error: expect.stringContaining("resolution document") });

    expect(
      validateProjectDecisionPayload("approve", {
        ...validPayload,
        resolution_document_id: MINUTES_ID,
      }),
    ).toEqual({
      error: "The meeting minutes and resolution must be different files.",
    });
  });

  it("rejects an unknown action", () => {
    expect(validateProjectDecisionPayload("publish_bidding", validPayload)).toEqual(
      { error: "Invalid decision action." },
    );
  });
});
