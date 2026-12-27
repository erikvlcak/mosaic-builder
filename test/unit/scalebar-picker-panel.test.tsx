// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ScalebarPickerPanel } from "../../src/renderer/components/Properties/ScalebarPickerPanel";
import {
  initialDefaultScalebarStyle,
  type DefaultScalebarStyle,
} from "../../src/renderer/model/default-scalebar-style";

describe("ScalebarPickerPanel calibration status", () => {
  it.each([
    [0, 0, null],
    [3, 3, null],
    [2, 3, "1 of 3 images has no scale yet: a click on it asks for one first."],
    [0, 1, "1 of 1 image has no scale yet: a click on it asks for one first."],
    [
      1,
      3,
      "2 of 3 images have no scale yet: a click on one asks for it first.",
    ],
  ])(
    "%d of %d images calibrated is said only as far as it matters",
    (calibratedCount, placedCount, text) => {
      render(
        <ScalebarPickerPanel
          value={initialDefaultScalebarStyle()}
          figureCorner="tr"
          onChange={vi.fn()}
          calibratedCount={calibratedCount}
          placedCount={placedCount}
        />,
      );
      const status = screen.queryByTestId("scalebar-cal-status");
      expect(status?.textContent ?? null).toBe(text);
    },
  );

  it("says nothing about scales while the unit is px", () => {
    render(
      <ScalebarPickerPanel
        value={{ ...initialDefaultScalebarStyle(), lengthUnit: "px" }}
        figureCorner="tr"
        onChange={vi.fn()}
        calibratedCount={0}
        placedCount={2}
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
