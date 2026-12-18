// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import PortalNav from "./PortalNav";

const state = vi.hoisted(() => ({ pathname: "/public_portal" }));

vi.mock("next/navigation", () => ({
  usePathname: () => state.pathname,
}));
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

afterEach(() => {
  cleanup();
  state.pathname = "/public_portal";
});

describe("PortalNav", () => {
  it("keeps the brand link accessible while hiding the brand text on narrow screens", () => {
    render(<PortalNav />);

    const brandLink = screen.getByRole("link", { name: "SK-Ledge home" });
    expect(brandLink.getAttribute("href")).toBe("/");

    const brandText = screen.getByText("SK-Ledge");
    expect(brandText.parentElement?.className).toContain("hidden");
    expect(brandText.parentElement?.className).toContain("sm:block");

    expect(
      screen.getByRole("link", { name: /Public Bidding/i }).className,
    ).toContain("whitespace-nowrap");
    expect(
      screen.getByRole("link", { name: /Access Portal/i }).className,
    ).toContain("whitespace-nowrap");
  });

  it("shows the public portal link on the bidding page", () => {
    state.pathname = "/open_bidding";
    render(<PortalNav />);

    expect(screen.getByRole("link", { name: /Public Portal/i })).toBeTruthy();
  });
});
