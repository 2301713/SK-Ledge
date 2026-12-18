// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import Select from "./Select";

afterEach(cleanup);

describe("Select", () => {
  it("is labelled, opens a listbox, and commits the keyboard-highlighted option", () => {
    const onChange = vi.fn();
    render(
      <>
        <label htmlFor="category">Category</label>
        <Select id="category" value="a" onChange={onChange}>
          <option value="a">Alpha</option>
          <option value="b">Beta</option>
        </Select>
      </>,
    );

    const trigger = screen.getByRole("combobox", { name: "Category" });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "ArrowDown" });

    const listbox = screen.getByRole("listbox");
    expect(trigger.getAttribute("aria-controls")).toBe(listbox.id);
    expect(trigger.getAttribute("aria-activedescendant")).toBeTruthy();

    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    fireEvent.keyDown(trigger, { key: "Enter" });

    expect(onChange).toHaveBeenCalledWith("b");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("marks invalid controls for assistive technology and styling", () => {
    render(
      <Select value="" onChange={() => {}} aria-invalid="true">
        <option value="">Select one</option>
      </Select>,
    );

    expect(screen.getByRole("combobox").getAttribute("aria-invalid")).toBe(
      "true",
    );
  });
});
