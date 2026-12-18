import { render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AmountPreview from "./AmountPreview";

vi.mock("lucide-react-native", () => {
  const Stub = () => null;
  return { CheckCircle: Stub, CircleAlert: Stub };
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("AmountPreview", () => {
  it("shows the peso words and saved peso value for a bid", () => {
    render(<AmountPreview value="1500.50" unit="pesos" />);

    expect(
      screen.getByText(/one thousand five hundred pesos and 50\/100 centavos/),
    ).toBeTruthy();
    expect(screen.getByText(/Will be saved as .*1,500\.50 in pesos\./)).toBeTruthy();
  });

  it("shows whole pesos as whole and explains centavos storage", () => {
    render(<AmountPreview value="1500" />);

    expect(screen.getByText(/one thousand five hundred pesos/)).toBeTruthy();
    expect(screen.getByText(/Whole pesos — will be recorded as 150,000 centavos/)).toBeTruthy();
  });

  it("shows the parse error for a third decimal place", () => {
    render(<AmountPreview value="10.555" unit="pesos" />);

    expect(screen.getByText(/Only two decimal places are allowed/)).toBeTruthy();
  });
});
