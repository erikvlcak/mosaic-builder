// @vitest-environment jsdom

import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  SymbolStyleControls,
  type SymbolStyleValue,
} from "../../src/renderer/components/Properties/SymbolStyleControls";

const OUTLINED: SymbolStyleValue = {
  fillMode: "outlined",
  strokeStyle: "solid",
  strokeWidthPx: 2,
  color: "#000000",
  halo: false,
};
const FILLED: SymbolStyleValue = { ...OUTLINED, fillMode: "filled" };

function show(value: SymbolStyleValue, canFill = true, more = {}) {
  const onChange = vi.fn();
  render(
    <SymbolStyleControls
      value={value}
      canFill={canFill}
      onChange={onChange}
      {...more}
    />,
  );
  return onChange;
}
const isDisabled = (testId: string) =>
  screen.getByTestId(testId).hasAttribute("disabled");

describe("<SymbolStyleControls>", () => {
  it.each([
    ["disabled", "stroke-only", false],
    ["enabled", "closed", true],
  ])("Filled toggle is %s when active shape is %s", (_, _shape, canFill) => {
    show(OUTLINED, canFill);
    expect(isDisabled("symbol-fill-mode-filled")).toBe(!canFill);
  });

  it("stroke-style and stroke-width inputs are disabled when fillMode='filled' on a closed shape", () => {
    show(FILLED);
    expect(isDisabled("symbol-stroke-style")).toBe(true);
    expect(isDisabled("symbol-stroke-width")).toBe(true);
  });

  it("keeps the stroke for the shapes that can't be filled, where it is for all", () => {
    show(FILLED, true, { hasStroke: true });
    expect(isDisabled("symbol-stroke-style")).toBe(false);
    expect(isDisabled("symbol-stroke-width")).toBe(false);
  });

  it("stroke-style and stroke-width inputs are enabled when fillMode='outlined'", () => {
    show(OUTLINED);
    expect(isDisabled("symbol-stroke-style")).toBe(false);
    expect(isDisabled("symbol-stroke-width")).toBe(false);
  });

  it("shows the stroke style like every other list", () => {
    show(OUTLINED);
    const list = screen.getByLabelText("Stroke style");
    expect(list).toBe(screen.getByTestId("symbol-stroke-style"));
    expect(list.className).toBe("input");
  });

  it("takes no outline so thin that nothing is left of the symbol", () => {
    const onChange = show(OUTLINED);
    const width = screen.getByLabelText("Stroke width");
    fireEvent.input(width, { target: { value: "0" } });
    expect(onChange).toHaveBeenLastCalledWith({ strokeWidthPx: 0.5 });
  });

  it("toggling Filled → Outlined patches the style", async () => {
    const onChange = show(FILLED);
    await userEvent.click(screen.getByTestId("symbol-fill-mode-outlined"));
    expect(onChange).toHaveBeenCalledWith({ fillMode: "outlined" });
  });

  it("says when a change is complete: a choice at once, a color never", () => {
    const onCommit = vi.fn();
    show(OUTLINED, true, { onCommit });
    fireEvent.input(screen.getByLabelText("Color"), {
      target: { value: "#ff0000" },
    });
    fireEvent.blur(screen.getByLabelText("Color"));
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("Halo"));
    expect(onCommit).toHaveBeenCalledTimes(1);
  });
});
