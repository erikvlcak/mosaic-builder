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

function show(value: SymbolStyleValue, onCommit = vi.fn(), onChange = vi.fn()) {
  render(
    <SymbolStyleControls
      value={value}
      onChange={onChange}
      onCommit={onCommit}
    />,
  );
  return onChange;
}

describe("<SymbolStyleControls>", () => {
  it("shows the stroke style like every other list", () => {
    show(OUTLINED);
    expect(screen.getByLabelText("Stroke style").className).toBe("input");
  });

  // Of the symbols that this is for, some can't be filled.
  it("keeps the stroke while the fill is on", () => {
    show(FILLED);
    for (const name of ["Stroke style", "Stroke width"]) {
      expect(screen.getByLabelText(name).hasAttribute("disabled")).toBe(false);
    }
  });

  it("takes no outline so thin that nothing is left of the symbol", () => {
    const onChange = show(OUTLINED);
    const width = screen.getByLabelText("Stroke width");
    fireEvent.input(width, { target: { value: "0" } });
    expect(onChange).toHaveBeenLastCalledWith({ strokeWidthPx: 0.5 });
  });

  it("toggling Filled → Outlined patches the style", async () => {
    const onChange = show(FILLED);
    await userEvent.click(screen.getByRole("button", { name: "Outlined" }));
    expect(onChange).toHaveBeenCalledWith({ fillMode: "outlined" });
  });

  it("leaves it to others to say when a color is complete", () => {
    const onCommit = vi.fn();
    show(OUTLINED, onCommit);
    fireEvent.input(screen.getByLabelText("Color"), {
      target: { value: "#ff0000" },
    });
    fireEvent.blur(screen.getByLabelText("Color"));
    expect(onCommit).not.toHaveBeenCalled();
  });

  it.each([
    ["Fill", () => fireEvent.click(screen.getByText("Filled"))],
    [
      "Stroke style",
      () =>
        fireEvent.change(screen.getByLabelText("Stroke style"), {
          target: { value: "dashed" },
        }),
    ],
    ["Halo", () => fireEvent.click(screen.getByLabelText("Halo"))],
  ])("makes %s a step of its own, apart from an open edit", (_name, choose) => {
    const calls: string[] = [];
    show(
      OUTLINED,
      vi.fn(() => calls.push("commit")),
      vi.fn(() => calls.push("change")),
    );
    choose();
    expect(calls).toEqual(["commit", "change", "commit"]);
  });
});
