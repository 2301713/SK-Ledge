// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import NavBar from "./NavigationBar";

vi.mock("next/image", () => ({ default: () => null }));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("../ConnectButton", () => ({
  ConnectButton: () => <button type="button">Connect Wallet</button>,
}));

afterEach(() => {
  cleanup();
});

describe("NavigationBar", () => {
  it("uses the mobile menu at tablet widths instead of squeezing the desktop nav", () => {
    render(<NavBar />);

    const homeLink = screen.getByRole("link", { name: "Home" });
    expect(homeLink.closest("nav")?.className).toContain("hidden lg:flex");

    const toggle = screen.getByRole("button", { name: "Toggle menu" });
    expect(toggle.className).toContain("lg:hidden");

    const signIn = screen.getByRole("link", { name: "Sign In" });
    expect(signIn.className).toContain("whitespace-nowrap");
    expect(
      screen.getByText("SK-Ledge").className,
    ).toContain("whitespace-nowrap");

    fireEvent.click(toggle);
    expect(screen.getAllByRole("link", { name: "Sign In" })).toHaveLength(2);
  });
});
