// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import SetCeilingForm from "./SetCeilingForm";

vi.mock("wagmi", () => ({
  useAccount: () => ({ address: "0x0000000000000000000000000000000000000001" }),
  useReadContract: () => ({ data: undefined, isLoading: false }),
  useWriteContract: () => ({
    writeContract: vi.fn(),
    isPending: false,
    error: null,
    reset: vi.fn(),
  }),
  useWaitForTransactionReceipt: () => ({
    isLoading: false,
    isSuccess: false,
  }),
}));

afterEach(() => {
  cleanup();
});

describe("SetCeilingForm amount field", () => {
  it("associates the label and accepts formatted peso entry", () => {
    render(<SetCeilingForm barangay="Alangilan, Batangas City" />);

    const input = screen.getByLabelText("Ceiling Amount (PHP)");
    expect(input.tagName).toBe("INPUT");
    expect(input.getAttribute("type")).toBe("text");
    expect(input.getAttribute("inputmode")).toBe("decimal");

    fireEvent.change(input, { target: { value: "25,000.50" } });

    expect((input as HTMLInputElement).value).toBe("25,000.50");
    expect(
      screen.getByText(/twenty-five thousand pesos and 50\/100 centavos/),
    ).toBeTruthy();
    expect(screen.getByText(/Recorded on-chain as 2,500,050 centavos/)).toBeTruthy();
  });
});
