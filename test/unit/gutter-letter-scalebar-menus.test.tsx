// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import type { MenuTarget } from "../../src/renderer/interaction/intents";
import type { ScaleBarAnnotation } from "../../src/renderer/model/annotations";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { DEFAULT_TRANSFORM, type Panel } from "../../src/renderer/model/panels";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import { openInApp, stubBrowser } from "../helpers/app";
import { image } from "../helpers/figures";
import {
  control,
  isGray,
  item,
  menu,
  openMenuOf,
  renderMenu,
} from "../helpers/menus";

// Read once on import, for the glyph of the Delete key.
vi.hoisted(() =>
  Object.defineProperty(navigator, "userAgent", { value: "Macintosh" }),
);

const BLANK = initialFigureState();
const [A, ...REST] = BLANK.panels as [Panel, ...Panel[]];

const IMAGE: ImagePoolItem = {
  ...image("img1"),
  calibration: { unit: "um", pixelsPerUnit: 2, source: "manual" },
};
const BAR: ScaleBarAnnotation = {
  id: "b1",
  kind: "scalebar",
  z: 10,
  panelId: A.id,
  lengthValue: 20,
  lengthUnit: "um",
  style: { corner: "br" },
};
/** A calibrated image at the top left, with a scale bar. */
const WITH_BAR: FigureState = {
  ...BLANK,
  pool: [IMAGE],
  panels: [
    { ...A, imageId: IMAGE.id, transform: { ...DEFAULT_TRANSFORM } },
    ...REST,
  ],
  annotations: [BAR],
};

const inMenu = (name: string) =>
  menu()!.querySelector<HTMLInputElement>(`[aria-label="${name}"]`)!;
const press = (name: string) => fireEvent.click(inMenu(name));
const input = (name: string, value: string) =>
  fireEvent.input(inMenu(name), { target: { value } });
/** A visit to a field or to the color picker. */
function edit(name: string, ...values: string[]): void {
  act(() => inMenu(name).focus());
  for (const value of values) input(name, value);
  fireEvent.change(inMenu(name));
}

describe("the items and their undo steps", () => {
  let state: FigureState;
  const onClose = vi.fn();
  const onCalibrate = vi.fn();

  const undo = () => fireEvent.click(screen.getByText("Undo"));

  const GUTTER: MenuTarget = { kind: "gutter" };
  const SCALE_BAR: MenuTarget = { kind: "scalebar", annotationId: BAR.id };
  const LETTER: MenuTarget = { kind: "letter", panelId: A.id };
  const open = (target: MenuTarget, start = BLANK, hasPicture = true) =>
    renderMenu({
      target,
      start,
      env: { hasPicture: () => hasPicture, onCalibrate },
      onClose,
      onState: (now) => (state = now),
    });

  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const COLOR = (name: string) => [name, `${name} hex`];
  it.each<[string, MenuTarget, string[]]>([
    ["Gutter", GUTTER, ["Gutter settings…"]],
    [
      "Scale bar",
      SCALE_BAR,
      [
        ...["Length", "Unit", "Font"],
        ...["Decrease label size", "Label size", "Increase label size"],
        ...["Decrease thickness", "Thickness", "Increase thickness"],
        ...[...COLOR("Color"), "Halo✓"],
        ...["Top-left", "Top-right", "Bottom-left", "Bottom-right"],
        ...["Reset corner", "Show label✓", "Reset this scale bar"],
        "—",
        "Recalibrate…",
        "Delete⌫",
        "—",
        "Select all scale bars",
        "Settings for all scale bars…",
      ],
    ],
    [
      "Letter",
      LETTER,
      [
        ...["Text", "Font", "Decrease size", "Size", "Increase size"],
        ...["Bold", "Italic", ...COLOR("Color")],
        ...[...COLOR("Background"), "Background transparent", "Halo✓"],
        ...["Top-left", "Top-right", "Bottom-left", "Bottom-right"],
        "Reset this letter",
        "—",
        "Select all letters",
        "Settings for all letters…",
      ],
    ],
  ])("the %s menu has the design's items in its order", (name, target, all) => {
    open(target, WITH_BAR);
    expect(menu()!.getAttribute("aria-label")).toBe(name);
    const found = menu()!.querySelectorAll(
      "button, input, select, [role=separator]",
    );
    expect(
      Array.from(found, (el) =>
        el.getAttribute("role") === "separator"
          ? "—"
          : (el.getAttribute("aria-label") ?? el.textContent),
      ),
    ).toEqual(all);
  });

  it("changes a scale bar's length, unit and corner, a step each", () => {
    open(SCALE_BAR, WITH_BAR);
    edit("Length", "5", "50");
    fireEvent.change(inMenu("Unit"), { target: { value: "mm" } });
    press("Top-right");
    press("Top-left");
    // Already there: no step.
    press("Top-left");
    const [now] = state.annotations;
    expect(now).toEqual({
      ...BAR,
      // The same length as the 50 µm before.
      lengthValue: 0.05,
      lengthUnit: "mm",
      style: { corner: "tl" },
    });
    expect(onClose).not.toHaveBeenCalled();
    undo();
    expect(state.annotations[0]).toMatchObject({ style: { corner: "tr" } });
    undo();
    expect(state.annotations[0]).toMatchObject({ style: { corner: "br" } });
    undo();
    expect(state.annotations[0]).toMatchObject({
      lengthValue: 50,
      lengthUnit: "um",
    });
    undo();
    expect(state.annotations).toEqual([BAR]);
  });

  it("a new unit is one step, apart from the length still being typed", () => {
    open(SCALE_BAR, WITH_BAR);
    input("Length", "5");
    input("Length", "50");
    fireEvent.change(inMenu("Unit"), { target: { value: "mm" } });
    const typed = { ...BAR, lengthValue: 50 };
    const inMm = { ...BAR, lengthValue: 0.05, lengthUnit: "mm" };
    expect(state.annotations).toEqual([inMm]);
    undo();
    expect(state.annotations).toEqual([typed]);
    undo();
    expect(state.annotations).toEqual([BAR]);
  });

  it("shows the figure's corner for a scale bar without its own", () => {
    const { style: _own, ...bar } = BAR;
    const { globalStyle } = BLANK;
    const scalebar = { ...globalStyle.scalebar, corner: "tr" as const };
    open(SCALE_BAR, {
      ...WITH_BAR,
      annotations: [bar],
      globalStyle: { ...globalStyle, scalebar },
    });
    expect(inMenu("Top-right").getAttribute("aria-pressed")).toBe("true");
  });

  it("a scale bar's own look is its alone, and Reset keeps its length", () => {
    const other: ScaleBarAnnotation = { ...BAR, id: "b2" };
    open(SCALE_BAR, { ...WITH_BAR, annotations: [BAR, other] });
    fireEvent.click(control("Show label"));
    press("Increase thickness");
    edit("Color", "#00aa00");
    const own = { thicknessPx: 5, showLabel: false, color: "#00aa00" };
    expect(state.annotations).toEqual([
      { ...BAR, style: { corner: "br", ...own } },
      other,
    ]);
    press("Reset corner");
    expect(state.annotations[0]).toEqual({ ...BAR, style: own });
    fireEvent.click(item("Reset this scale bar"));
    const { style: _own, ...bar } = BAR;
    expect(state.annotations).toEqual([bar, other]);
    expect(isGray(item("Reset this scale bar"))).toBe(true);
  });

  it("recalibrates the bar's image, once its picture is there", () => {
    const { unmount } = open(SCALE_BAR, WITH_BAR, false);
    expect(isGray(item("Recalibrate…"))).toBe(true);
    unmount();
    open(SCALE_BAR, WITH_BAR);
    fireEvent.click(item("Recalibrate…"));
    expect(onCalibrate).toHaveBeenCalledWith(IMAGE.id);
  });

  it("changes a letter's text and color, and Reset keeps the text", () => {
    open(LETTER);
    expect(isGray(item("Reset this letter"))).toBe(true);
    expect(inMenu("Text").placeholder).toBe("A");
    edit("Text", "x", "x1");
    expect(isGray(item("Reset this letter"))).toBe(true);
    edit("Color", "#00aa00");
    const changed = { [A.id]: { text: "x1", style: { color: "#00aa00" } } };
    expect(state.letterOverrides).toEqual(changed);
    fireEvent.click(item("Reset this letter"));
    expect(onClose).toHaveBeenCalledOnce();
    expect(state.letterOverrides).toEqual({ [A.id]: { text: "x1" } });
    undo();
    expect(state.letterOverrides).toEqual(changed);
    undo();
    expect(state.letterOverrides).toEqual({ [A.id]: { text: "x1" } });
    undo();
    expect(state.letterOverrides).toEqual({});
  });

  it("shows how the letter is drawn, and resets one setting at a time", () => {
    const style = { bold: false, corner: "bl", sizePt: 20 } as const;
    const { globalStyle } = BLANK;
    open(LETTER, {
      ...BLANK,
      globalStyle: {
        ...globalStyle,
        letters: { ...globalStyle.letters, italic: true, sizePt: 9 },
      },
      letterOverrides: { [A.id]: { text: "x", style } },
    });
    const size = () => screen.getByRole<HTMLInputElement>("spinbutton");
    const pressed = (name: string) => inMenu(name).getAttribute("aria-pressed");
    expect(size().value).toBe("20");
    expect(pressed("Bold")).toBe("false");
    expect(pressed("Italic")).toBe("true");
    expect(pressed("Bottom-left")).toBe("true");
    press("Reset size");
    press("Reset bold and italic");
    expect(size().value).toBe("9");
    expect(pressed("Bold")).toBe("true");
    expect(state.letterOverrides).toEqual({
      [A.id]: { text: "x", style: { corner: "bl" } },
    });
    undo();
    expect(pressed("Bold")).toBe("false");
  });

  it("an emptied letter is automatic again and keeps its color", () => {
    const style = { color: "#00aa00" };
    open(LETTER, {
      ...BLANK,
      letterOverrides: { [A.id]: { text: "x", style } },
    });
    input("Text", "");
    expect(state.letterOverrides).toEqual({ [A.id]: { style } });
    expect(inMenu("Text").placeholder).toBe("A");
  });
});

describe("in the app", () => {
  stubBrowser();
  beforeEach(() => openInApp(WITH_BAR));

  const bars = () => screen.queryAllByTestId("anno-hit-b1");
  const undo = () => fireEvent.click(screen.getByTestId("undo-btn"));

  it("Recalibrate… opens calibration and adds no second bar", () => {
    openMenuOf("anno-hit-b1");
    fireEvent.click(item("Recalibrate…"));
    const canvas = screen.getByTestId("calibration-canvas");
    fireEvent.click(canvas, { clientX: 10, clientY: 10 });
    fireEvent.click(canvas, { clientX: 90, clientY: 10 });
    fireEvent.click(screen.getByTestId("calibration-save"));
    expect(screen.queryByTestId("calibration-modal")).toBeNull();
    expect(screen.queryAllByTestId(/^anno-hit-(?!letter)/)).toEqual(bars());
    expect(bars()).toHaveLength(1);
  });

  it("Delete removes the bar the menu is about", () => {
    openMenuOf("anno-hit-b1");
    fireEvent.click(item("Delete"));
    expect(bars()).toHaveLength(0);
    undo();
    expect(bars()).toHaveLength(1);
  });
});
