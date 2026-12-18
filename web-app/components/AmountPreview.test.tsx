// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import AmountPreview from "./AmountPreview";

afterEach(cleanup);

describe("AmountPreview", () => {
  it("shows words and centavos for a valid amount", () => {
    render(<AmountPreview value="1500.50" />);

    expect(screen.getByText(/one thousand five hundred pesos and 50\/100 centavos/)).toBeTruthy();
    expect(screen.getByText("Recorded on-chain as 150,050 centavos.")).toBeTruthy();
  });

  it("shows the parse error without rounding", () => {
    render(<AmountPreview value="10.555" />);

    expect(screen.getByRole("alert").textContent).toContain(
      "Only two decimal places are allowed",
    );
  });

  it("describes off-chain peso fields without claiming on-chain storage", () => {
    render(<AmountPreview value="1500" offChain storageUnit="pesos" />);

    expect(screen.getByText(/Whole pesos — saved as/)).toBeTruthy();
    expect(screen.getByText(/in pesos\./)).toBeTruthy();
    expect(screen.queryByText(/on-chain/i)).toBeNull();
  });
});
