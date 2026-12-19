// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import CoaReviewNotice from "./CoaReviewNotice";

afterEach(() => cleanup());

describe("CoaReviewNotice", () => {
  it("explains COA review records as recordkeeping only", () => {
    render(<CoaReviewNotice />);

    expect(screen.getByText(/Recordkeeping only\./i)).toBeTruthy();
    expect(
      screen.getByText(/does not conduct the COA review, issue official COA findings/i),
    ).toBeTruthy();
    expect(screen.getByText(/approve the project, or release funds/i)).toBeTruthy();
  });

  it("keeps bidding separate from COA review", () => {
    render(<CoaReviewNotice />);

    expect(
      screen.getByText(/Bidding does not wait for a COA review/i),
    ).toBeTruthy();
    expect(
      screen.getByText(/separate from the recorded SK Council decision/i),
    ).toBeTruthy();
  });

  it("leaves the annual Priority SK review informational only", () => {
    render(<CoaReviewNotice />);

    expect(screen.getByText(/Priority SKs/i)).toBeTruthy();
    expect(screen.getByText(/unconfirmed/i)).toBeTruthy();
    expect(
      screen.getByText(/does not create a workflow for it/i),
    ).toBeTruthy();
  });
});
