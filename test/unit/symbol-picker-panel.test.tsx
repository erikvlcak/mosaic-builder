// @vitest-environment jsdom

import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SymbolPickerPanel } from "../../src/renderer/components/Properties/SymbolPickerPanel";
import { SymbolStyleControls } from "../../src/renderer/components/Properties/SymbolStyleControls";
import {
  initialDefaultSymbolStyle,
  type DefaultSymbolStyle,
} from "../../src/renderer/model/default-symbol-style";

describe("<SymbolPickerPanel>", () => {
  it("clicking a shape in the grid updates the picker style", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <SymbolPickerPanel
        value={initialDefaultSymbolStyle()}
        onChange={onChange}
      />,
    );
    await user.click(screen.getByTestId("symbol-grid-cell-shape-circle"));
    const calls = onChange.mock.calls.map(([c]) => c as DefaultSymbolStyle);
    expect(calls.some((p) => p.symbolId === "shape-circle")).toBe(true);
  });

  it("Filled toggle is disabled when active shape is stroke-only", () => {
    render(
      <SymbolPickerPanel
        value={{
          ...initialDefaultSymbolStyle(),
          symbolId: "arrow-line-right",
          fillMode: "outlined",
        }}
        onChange={() => {}}
      />,
    );
    const filledBtn = screen.getByTestId("symbol-fill-mode-filled");
    expect(filledBtn.hasAttribute("disabled")).toBe(true);
  });

  it("Filled toggle is enabled when active shape is closed", () => {
    render(
      <SymbolPickerPanel
        value={{
          ...initialDefaultSymbolStyle(),
          symbolId: "shape-circle",
          fillMode: "outlined",
        }}
        onChange={() => {}}
      />,
    );
    const filledBtn = screen.getByTestId("symbol-fill-mode-filled");
    expect(filledBtn.hasAttribute("disabled")).toBe(false);
  });

  it("stroke-style and stroke-width inputs are disabled when fillMode='filled' on a closed shape", () => {
    render(
      <SymbolPickerPanel
        value={{
          ...initialDefaultSymbolStyle(),
          symbolId: "shape-circle",
          fillMode: "filled",
        }}
        onChange={() => {}}
      />,
    );
    expect(
      screen.getByTestId("symbol-stroke-style").hasAttribute("disabled"),
    ).toBe(true);
    expect(
      screen.getByTestId("symbol-stroke-width").hasAttribute("disabled"),
    ).toBe(true);
  });

  it("shows the stroke style like every other list", () => {
    render(
      <SymbolPickerPanel
        value={{ ...initialDefaultSymbolStyle(), fillMode: "outlined" }}
        onChange={vi.fn()}
      />,
    );
    const list = screen.getByLabelText("Stroke style");
    expect(list).toBe(screen.getByTestId("symbol-stroke-style"));
    expect(list.className).toBe("input");
  });

  it("takes no outline so thin that nothing is left of the symbol", () => {
    const onChange = vi.fn();
    render(
      <SymbolStyleControls
        value={{
          fillMode: "outlined",
          strokeStyle: "solid",
          strokeWidthPx: 2,
          color: "#000000",
        }}
        canFill
        onChange={onChange}
      />,
    );
    const width = screen.getByLabelText("Stroke width (px)");
    fireEvent.input(width, { target: { value: "0" } });
    expect(onChange).toHaveBeenLastCalledWith({ strokeWidthPx: 0.5 });
  });

  it("stroke-style and stroke-width inputs are enabled when fillMode='outlined'", () => {
    render(
      <SymbolPickerPanel
        value={{
          ...initialDefaultSymbolStyle(),
          symbolId: "shape-circle",
          fillMode: "outlined",
        }}
        onChange={() => {}}
      />,
    );
    expect(
      screen.getByTestId("symbol-stroke-style").hasAttribute("disabled"),
    ).toBe(false);
    expect(
      screen.getByTestId("symbol-stroke-width").hasAttribute("disabled"),
    ).toBe(false);
  });

  it("toggling Filled → Outlined patches the style", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <SymbolPickerPanel
        value={{
          ...initialDefaultSymbolStyle(),
          symbolId: "shape-circle",
          fillMode: "filled",
        }}
        onChange={onChange}
      />,
    );
    await user.click(screen.getByTestId("symbol-fill-mode-outlined"));
    const calls = onChange.mock.calls.map(([c]) => c as DefaultSymbolStyle);
    expect(calls.some((p) => p.fillMode === "outlined")).toBe(true);
  });
});
