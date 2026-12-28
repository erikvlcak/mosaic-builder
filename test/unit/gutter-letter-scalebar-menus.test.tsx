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
/** An edit or a visit to the color picker, until the field is left. */
function edit(name: string, ...values: string[]): void {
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
    [
      "Gutter",
      GUTTER,
      [
        "Decrease gutter width",
        "Gutter width",
        "Increase gutter width",
        ...COLOR("Gutter color"),
        "Outer gutter✓",
        "—",
        "Make rows and columns equal",
      ],
    ],
    [
      "Scale bar",
      SCALE_BAR,
      [
        ...["Length", "Unit"],
        ...["Top-left", "Top-right", "Bottom-left", "Bottom-right"],
        "—",
        "Recalibrate…",
        "Delete⌫",
        "—",
        "Style for all scale bars…",
      ],
    ],
    [
      "Letter",
      LETTER,
      [
        "Text",
        ...COLOR("Color"),
        "Reset this letter",
        "—",
        "Style for all letters…",
        "Hide all letters",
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

  it("clicks on the gutter's + are one step, and Outer gutter another", () => {
    open(GUTTER, { ...BLANK, gutterPx: 38 });
    press("Increase gutter width");
    press("Increase gutter width");
    expect(state.gutterPx).toBe(40);
    expect(isGray(inMenu("Increase gutter width"))).toBe(true);
    fireEvent.click(control("Outer gutter"));
    expect(state.outerGutter).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
    undo();
    expect(state).toMatchObject({ gutterPx: 40, outerGutter: true });
    undo();
    expect(state.gutterPx).toBe(38);
  });

  it("a visit to the color picker is one step, however long it takes", () => {
    vi.useFakeTimers();
    open(GUTTER);
    for (const color of ["#aa0000", "#bb0000", "#cc0000"]) {
      input("Gutter color", color);
      act(() => {
        vi.advanceTimersByTime(1000);
      });
    }
    fireEvent.change(inMenu("Gutter color"));
    press("Decrease gutter width");
    expect(state.gutterColor).toBe("#CC0000");
    undo();
    expect(state.gutterColor).toBe("#CC0000");
    undo();
    expect(state).toEqual(BLANK);
  });

  it("evens out dragged rows and columns, and a free layout", () => {
    const EQUAL = BLANK.layout;
    const rects = Object.fromEntries(
      BLANK.panels.map((p, i) => [p.id, { x: 0, y: i * 100, w: 90, h: 90 }]),
    );
    for (const layout of [
      { kind: "uniform", colWeights: [0.7, 0.3], rowWeights: [0.5, 0.5] },
      { kind: "uniform", colWeights: [0.5, 0.5], rowWeights: [0.4, 0.6] },
      { kind: "free", rects },
    ] as const) {
      const { unmount } = open(GUTTER, {
        ...BLANK,
        layout: layout as unknown as FigureState["layout"],
      });
      fireEvent.click(item("Make rows and columns equal"));
      expect(state.layout).toEqual(EQUAL);
      undo();
      expect(state.layout).toEqual(layout);
      unmount();
    }
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("can't even out equal ones, also after dragging a third back", () => {
    const third = 0.333333333333;
    open(GUTTER, {
      ...BLANK,
      layout: {
        kind: "uniform",
        colWeights: [third, 0.333333333334, 1 / 3],
        rowWeights: [1],
      },
    });
    expect(isGray(item("Make rows and columns equal"))).toBe(true);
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
    // Shown already: the bar goes on following.
    press("Top-right");
    expect(state.annotations).toEqual([bar]);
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

  const LETTER_A = `anno-hit-letter:${A.id}`;
  const bars = () => screen.queryAllByTestId("anno-hit-b1");
  const undo = () => fireEvent.click(screen.getByTestId("undo-btn"));
  it.each([
    ["anno-hit-b1", "Style for all scale bars…", "Scale bar style"],
    [LETTER_A, "Style for all letters…", "Letter style"],
  ])("from %s, %s opens the toolbar's popover", (testId, name, popover) => {
    openMenuOf(testId);
    fireEvent.click(item(name));
    expect(menu()).toBeNull();
    expect(screen.getByRole("dialog", { name: popover })).toBeTruthy();
  });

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

  it("Hide all letters hides them and leaves none selected", () => {
    const letters = () => screen.queryAllByTestId(/^anno-hit-letter/);
    const selected = () =>
      screen.queryAllByRole("button", { name: /^Letter “/, pressed: true });
    openMenuOf(LETTER_A);
    expect(selected()).toHaveLength(1);
    fireEvent.click(item("Hide all letters"));
    expect(menu()).toBeNull();
    expect(letters()).toHaveLength(0);
    expect(selected()).toEqual([]);
    undo();
    expect(letters()).toHaveLength(4);
    expect(selected()).toEqual([]);
  });
});
