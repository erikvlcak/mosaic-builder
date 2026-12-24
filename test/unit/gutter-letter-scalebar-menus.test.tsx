// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { App } from "../../src/renderer/App";
import {
  DocumentMenu,
  type MenuEnv,
} from "../../src/renderer/components/ContextMenu/DocumentMenu";
import type { MenuTarget } from "../../src/renderer/interaction/intents";
import type { ScaleBarAnnotation } from "../../src/renderer/model/annotations";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { DEFAULT_TRANSFORM, type Panel } from "../../src/renderer/model/panels";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import { toMosaicFile } from "../../src/renderer/model/serialize";
import { useHistoryReducer } from "../../src/renderer/state/use-history-reducer";
import type { MosaicApi } from "../../src/preload/api";

// Read once on import, for the glyph of the Delete key.
vi.hoisted(() =>
  Object.defineProperty(navigator, "userAgent", { value: "Macintosh" }),
);

const BLANK = initialFigureState();
const [A, ...REST] = BLANK.panels as [Panel, ...Panel[]];

const IMAGE: ImagePoolItem = {
  id: "img1",
  filename: "img1.png",
  filePath: "/figs/img1.png",
  mime: "image/png",
  width: 200,
  height: 100,
  bitDepth: 8,
  calibration: { unit: "um", pixelsPerUnit: 2, source: "manual" },
};
const BAR: ScaleBarAnnotation = {
  id: "b1",
  kind: "scalebar",
  z: 10,
  panelId: A.id,
  lengthValue: 20,
  lengthUnit: "um",
  cornerOverride: "br",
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

const menu = () => screen.queryByRole("menu");
const item = (name: string) => screen.getByRole("menuitem", { name });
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
const isGray = (el: Element) => el.getAttribute("aria-disabled") === "true";

describe("the items and their undo steps", () => {
  let state: FigureState;
  const onClose = vi.fn();
  const onCalibrate = vi.fn();

  function Page({
    target,
    start,
    hasPicture,
  }: {
    target: MenuTarget;
    start: FigureState;
    hasPicture: boolean;
  }) {
    const [now, dispatch, history] = useHistoryReducer(start);
    state = now;
    return (
      <>
        <button type="button" onClick={history.undo}>
          Undo
        </button>
        <DocumentMenu
          menu={{ target, x: 0, y: 0, fx: 0, fy: 0 }}
          env={
            {
              state,
              dispatch,
              hasPicture: () => hasPicture,
              onCalibrate,
            } as Partial<MenuEnv> as MenuEnv
          }
          onClose={onClose}
          onSettle={history.commit}
        />
      </>
    );
  }
  const undo = () => fireEvent.click(screen.getByText("Undo"));

  const GUTTER: MenuTarget = { kind: "gutter" };
  const SCALE_BAR: MenuTarget = { kind: "scalebar", annotationId: BAR.id };
  const LETTER: MenuTarget = { kind: "letter", panelId: A.id };
  const open = (target: MenuTarget, start = BLANK, hasPicture = true) =>
    render(<Page target={target} start={start} hasPicture={hasPicture} />);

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

  it("each click on the gutter's width and Outer gutter is a step", () => {
    open(GUTTER, { ...BLANK, gutterPx: 38 });
    press("Increase gutter width");
    press("Increase gutter width");
    expect(state.gutterPx).toBe(40);
    expect(isGray(inMenu("Increase gutter width"))).toBe(true);
    fireEvent.click(
      screen.getByRole("menuitemcheckbox", { name: "Outer gutter" }),
    );
    expect(state.outerGutter).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
    undo();
    expect(state).toMatchObject({ gutterPx: 40, outerGutter: true });
    undo();
    expect(state.gutterPx).toBe(39);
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
      lengthValue: 50,
      lengthUnit: "mm",
      cornerOverride: "tl",
    });
    expect(onClose).not.toHaveBeenCalled();
    undo();
    expect(state.annotations[0]).toMatchObject({ cornerOverride: "tr" });
    undo();
    expect(state.annotations[0]).toMatchObject({ cornerOverride: "br" });
    undo();
    expect(state.annotations[0]).toMatchObject({
      lengthValue: 50,
      lengthUnit: "um",
    });
    undo();
    expect(state.annotations).toEqual([BAR]);
  });

  it("shows the figure's corner for a scale bar without its own", () => {
    const { cornerOverride: _own, ...bar } = BAR;
    const { letters, scalebar } = BLANK.globalStyle;
    open(SCALE_BAR, {
      ...WITH_BAR,
      annotations: [bar],
      globalStyle: { letters, scalebar: { ...scalebar, corner: "tr" } },
    });
    expect(inMenu("Top-right").getAttribute("aria-pressed")).toBe("true");
  });

  it("recalibrates the bar's image, once its picture is there", () => {
    const { unmount } = open(SCALE_BAR, WITH_BAR, false);
    expect(isGray(item("Recalibrate…"))).toBe(true);
    unmount();
    open(SCALE_BAR, WITH_BAR);
    fireEvent.click(item("Recalibrate…"));
    expect(onCalibrate).toHaveBeenCalledWith(IMAGE.id);
  });

  it("changes a letter's text and color, and resets both", () => {
    open(LETTER);
    expect(isGray(item("Reset this letter"))).toBe(true);
    expect(inMenu("Text").placeholder).toBe("A");
    edit("Text", "x", "x1");
    edit("Color", "#00aa00");
    const changed = { [A.id]: { text: "x1", style: { color: "#00aa00" } } };
    expect(state.letterOverrides).toEqual(changed);
    fireEvent.click(item("Reset this letter"));
    expect(onClose).toHaveBeenCalledOnce();
    expect(state.letterOverrides).toEqual({});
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
  beforeEach(async () => {
    let sendMenuEvent: ((ev: "menu:open") => void) | undefined;
    const api: Partial<MosaicApi> = {
      onMenuEvent: (cb) => {
        sendMenuEvent = cb;
        return () => {};
      },
      onAppEvent: () => () => {},
      onSelectTab: () => () => {},
      syncTabs: () => {},
      loadProject: () =>
        Promise.resolve({
          ok: true,
          filePath: "/figs/a.mosaic",
          file: toMosaicFile({
            state: WITH_BAR,
            canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
            appVersion: "0.0.0",
          }),
          images: [
            {
              imageId: IMAGE.id,
              filePath: IMAGE.filePath,
              mime: "image/png" as const,
            },
          ],
          missing: [],
        }),
      loadWorkingCopy: () =>
        Promise.resolve({
          ok: true,
          copy: {
            width: 20,
            height: 10,
            rgba: new Uint8Array(800),
            stamp: { bytes: 1, mtimeMs: 1 },
          },
        }),
    };
    vi.stubGlobal("api", api);
    vi.stubGlobal("ImageData", class {});
    vi.stubGlobal("createImageBitmap", () =>
      Promise.resolve({ width: 20, height: 10, close: () => {} }),
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    // jsdom has no pointer events.
    vi.stubGlobal("PointerEvent", MouseEvent);
    render(<App />);
    await act(async () => {
      sendMenuEvent?.("menu:open");
      await new Promise((done) => setTimeout(done, 5));
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const LETTER_A = `anno-hit-letter:${A.id}`;
  const bars = () => screen.queryAllByTestId("anno-hit-b1");
  const undo = () => fireEvent.click(screen.getByTestId("undo-btn"));
  /** The figure is shown at its own size at (0, 0). */
  function openMenu(testId: string): void {
    const el = screen.getByTestId(testId);
    fireEvent.contextMenu(el, {
      clientX: parseFloat(el.style.left) + 2,
      clientY: parseFloat(el.style.top) + 2,
    });
  }

  it.each([
    ["anno-hit-b1", "Style for all scale bars…", "Scale bar style"],
    [LETTER_A, "Style for all letters…", "Letter style"],
  ])("from %s, %s opens the toolbar's popover", (testId, name, popover) => {
    openMenu(testId);
    fireEvent.click(item(name));
    expect(menu()).toBeNull();
    expect(screen.getByRole("dialog", { name: popover })).toBeTruthy();
  });

  it("Recalibrate… opens calibration and adds no second bar", () => {
    openMenu("anno-hit-b1");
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
    openMenu("anno-hit-b1");
    fireEvent.click(item("Delete"));
    expect(bars()).toHaveLength(0);
    undo();
    expect(bars()).toHaveLength(1);
  });

  it("Hide all letters hides them and leaves none selected", () => {
    const letters = () => screen.queryAllByTestId(/^anno-hit-letter/);
    const sidebar = () => screen.queryByRole("button", { name: /^Reset to g/ });
    openMenu(LETTER_A);
    expect(sidebar()).not.toBeNull();
    fireEvent.click(item("Hide all letters"));
    expect(menu()).toBeNull();
    expect(letters()).toHaveLength(0);
    expect(sidebar()).toBeNull();
    undo();
    expect(letters()).toHaveLength(4);
    expect(sidebar()).toBeNull();
  });
});
