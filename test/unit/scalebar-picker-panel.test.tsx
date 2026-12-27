// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ScalebarPickerPanel } from "../../src/renderer/components/Properties/ScalebarPickerPanel";
import {
  initialDefaultScalebarStyle,
  type DefaultScalebarStyle,
} from "../../src/renderer/model/default-scalebar-style";

describe("ScalebarPickerPanel calibration status", () => {
  it("reports how many placed images are calibrated", () => {
    render(
      <ScalebarPickerPanel
        value={initialDefaultScalebarStyle()}
        figureCorner="tr"
        onChange={vi.fn()}
        calibratedCount={1}
        placedCount={3}
      />,
    );
    expect(screen.getByTestId("scalebar-cal-status").textContent).toMatch(
      /1 of 3/,
    );
  });

  it("omits the status line when no counts are provided", () => {
    render(
      <ScalebarPickerPanel
        value={initialDefaultScalebarStyle()}
        figureCorner="tr"
        onChange={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("scalebar-cal-status")).toBeNull();
  });

  it("labels its corner 'Corner (this bar)' (B10)", () => {
    render(
      <ScalebarPickerPanel
        value={initialDefaultScalebarStyle()}
        figureCorner="tr"
        onChange={vi.fn()}
      />,
    );
    expect(
      screen.getByRole("group", { name: "Corner (this bar)" }),
    ).toBeTruthy();
  });

  it("shows no length and the figure's corner until they are chosen", () => {
    const onChange = vi.fn();
    const value = initialDefaultScalebarStyle();
    const show = (now: DefaultScalebarStyle) => (
      <ScalebarPickerPanel value={now} figureCorner="tr" onChange={onChange} />
    );
    const { rerender } = render(show(value));
    const length = screen.getByLabelText<HTMLInputElement>("Length");
    expect([length.value, length.placeholder]).toEqual(["", "Automatic"]);
    const pressed = () =>
      screen
        .getAllByRole("button", { pressed: true })
        .map((b) => b.getAttribute("aria-label"));
    expect(pressed()).toEqual(["Top-right"]);

    fireEvent.change(length, { target: { value: "20" } });
    expect(onChange).toHaveBeenLastCalledWith({ ...value, lengthValue: 20 });
    rerender(show({ ...value, lengthValue: 20, cornerOverride: "bl" }));
    expect(pressed()).toEqual(["Bottom-left"]);
    fireEvent.change(length, { target: { value: "" } });
    expect(onChange).toHaveBeenLastCalledWith({
      ...value,
      cornerOverride: "bl",
    });
  });
});
