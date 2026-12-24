// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useReducer } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { App } from "../../src/renderer/App";
import {
  DocumentMenu,
  type MenuEnv,
} from "../../src/renderer/components/ContextMenu/DocumentMenu";
import type { MenuTarget } from "../../src/renderer/interaction/intents";
import {
  figureReducer,
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import {
  DEFAULT_TRANSFORM,
  type Panel,
  type PanelTransform,
} from "../../src/renderer/model/panels";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import { toMosaicFile } from "../../src/renderer/model/serialize";
import type { LoadProjectResult, MosaicApi } from "../../src/preload/api";

// Read once on import: a Mac shows ⌫ for the key that removes.
vi.hoisted(() =>
  Object.defineProperty(navigator, "userAgent", { value: "Macintosh" }),
);

const RESET_TOOLTIP = "Reset framing, rotation, flips, fit and crop";

const IMAGE_ITEM: ImagePoolItem = {
  id: "img1",
  filename: "img1.png",
  filePath: "/figs/img1.png",
  mime: "image/png",
  width: 200,
  height: 100,
  bitDepth: 8,
};
const CALIBRATED: ImagePoolItem = {
  ...IMAGE_ITEM,
  calibration: { unit: "um", pixelsPerUnit: 2, source: "manual" },
};

const BLANK = initialFigureState();
const [A, B, C, D] = BLANK.panels as [Panel, Panel, Panel, Panel];

/** A 2 × 2 grid with an image at the top left. */
function figureWith(
  transform: Partial<PanelTransform> = {},
  item = IMAGE_ITEM,
): FigureState {
  const placed = {
    ...A,
    imageId: item.id,
    transform: { ...DEFAULT_TRANSFORM, ...transform },
  };
  return { ...BLANK, pool: [item], panels: [placed, B, C, D] };
}

const menu = () => screen.queryByRole("menu");
const item = (name: string) => screen.getByRole("menuitem", { name });
const button = (name: string) => screen.getByRole("button", { name });
const isGray = (el: Element) => el.getAttribute("aria-disabled") === "true";

/** The menu's lines: a row as `label: a | b`, a divider as `—`. */
const lines = () =>
  Array.from(menu()!.children, (line) => {
    if (line.getAttribute("role") === "separator") return "—";
    if (line.getAttribute("role") !== "group") return line.textContent;
    const buttons = Array.from(line.querySelectorAll("button"));
    const label = line.getAttribute("aria-label");
    return (
      (label === null ? "" : `${label}: `) +
      buttons.map((b) => b.textContent).join(" | ")
    );
  });

describe("the items", () => {
  let state: FigureState;

  function Menu({
    target,
    initial,
    env,
  }: {
    target: MenuTarget;
    initial: FigureState;
    env: Partial<MenuEnv>;
  }): JSX.Element {
    const [now, dispatch] = useReducer(figureReducer, initial);
    state = now;
    const nothing = (): void => {};
    return (
      <DocumentMenu
        menu={{ target, x: 0, y: 0, fx: 30, fy: 40 }}
        env={
          {
            state: now,
            dispatch,
            framedPanelId: null,
            canFrame: () => true,
            hasPicture: () => true,
            mergeSelection: [],
            ...env,
          } as MenuEnv
        }
        onClose={nothing}
        onSettle={nothing}
      />
    );
  }

  const IMAGE: MenuTarget = { kind: "image", panelId: A.id };
  const EMPTY: MenuTarget = { kind: "empty-panel", panelId: B.id };
  const open = (
    target: MenuTarget,
    initial = figureWith(),
    env: Partial<MenuEnv> = {},
  ) => render(<Menu target={target} initial={initial} env={env} />);
  const transform = () => state.panels[0]!.transform!;

  it("an image's, with the keys that do the same", () => {
    open(IMAGE);
    expect(lines()).toEqual([
      "Rotate 90°R | Flip HH | Flip VV | Reset0",
      "Fit | Fill | Stretch",
      "—",
      "Adjust framingEnter",
      "Crop…",
      "—",
      "Add: Text | Symbol | Scale bar",
      "Calibrate scale…",
      "—",
      "Remove from panel⌫",
    ]);
  });

  it("a cropped, merged image's in Frame mode", () => {
    const state = figureWith({ crop: { x: 0, y: 0, w: 0.5, h: 0.5 } });
    const [image] = state.panels;
    const onUnmerge = vi.fn();
    open(
      IMAGE,
      { ...state, panels: [{ ...image!, colSpan: 2 }, C, D] },
      { framedPanelId: A.id, onUnmerge },
    );
    expect(lines().slice(3, 6)).toEqual([
      "Done framingEsc",
      "Crop…",
      "Reset crop",
    ]);
    expect(lines().slice(-2)).toEqual(["UnmergeU", "Remove from panel⌫"]);
    fireEvent.click(item("Unmerge"));
    expect(onUnmerge).toHaveBeenCalledWith(A.id);
    fireEvent.click(item("Reset crop"));
    expect(transform().crop).toBeUndefined();
  });

  it("an empty panel's, a hidden panel's and a gap's", () => {
    const { panels } = figureWith();
    const { unmount } = open(EMPTY);
    // An empty panel isn't deleted by the Delete key, so it shows none.
    expect(lines()).toEqual([
      "Browse for image…",
      "Add: Text | Symbol",
      "—",
      "Hide panel",
      "Delete panel",
    ]);
    unmount();
    const hidden = { ...figureWith(), panels: [A, { ...B, hidden: true }] };
    const second = open({ kind: "hidden-panel", panelId: B.id }, hidden);
    expect(lines()).toEqual(["Show panel", "Delete panel"]);
    second.unmount();
    const gap = { ...figureWith(), panels: panels.slice(0, 3) };
    open({ kind: "gap", row: 1, col: 1 }, gap);
    expect(lines()).toEqual(["Restore panel"]);
  });

  it("change the image with each press", () => {
    open(IMAGE);
    fireEvent.click(button("Rotate 90°"));
    fireEvent.click(button("Rotate 90°"));
    fireEvent.click(button("Flip H"));
    fireEvent.click(button("Flip V"));
    fireEvent.click(button("Fill"));
    expect(transform()).toMatchObject({
      rotation: 180,
      flipH: true,
      flipV: true,
      fit: "cover",
    });
    const pressed = ["Fit", "Fill", "Stretch"].filter(
      (name) => button(name).getAttribute("aria-pressed") === "true",
    );
    expect(pressed).toEqual(["Fill"]);
    fireEvent.click(button("Reset"));
    expect(transform()).toEqual(DEFAULT_TRANSFORM);
    fireEvent.click(item("Remove from panel"));
    expect(state.panels[0]!.imageId).toBeUndefined();
  });

  it.each<[string, Partial<PanelTransform>, boolean]>([
    ["nothing", {}, true],
    ["a pan", { panY: 3 }, false],
    ["a flip", { flipV: true }, false],
    ["a fit", { fit: "stretch" }, false],
    ["a crop", { crop: { x: 0, y: 0, w: 0.5, h: 0.5 } }, false],
  ])("Reset with %s to reset", (_, over, gray) => {
    open(IMAGE, figureWith(over));
    expect(isGray(button("Reset"))).toBe(gray);
    expect(button("Reset").title).toBe(RESET_TOOLTIP);
  });

  it("are gray when they can't run", () => {
    const { unmount } = open(IMAGE, figureWith(), { canFrame: () => false });
    expect(isGray(item("Adjust framing"))).toBe(true);
    expect(isGray(item("Crop…"))).toBe(false);
    unmount();
    const onAddScaleBar = vi.fn();
    const noPicture = { hasPicture: () => false, onAddScaleBar };
    const second = open(IMAGE, figureWith(), noPicture);
    for (const name of ["Crop…", "Calibrate scale…"]) {
      expect(isGray(item(name))).toBe(true);
    }
    // It would open calibration, which needs the picture.
    expect(isGray(button("Scale bar"))).toBe(true);
    second.unmount();
    open(IMAGE, figureWith({}, CALIBRATED), noPicture);
    fireEvent.click(button("Scale bar"));
    expect(onAddScaleBar).toHaveBeenCalledWith(A.id);
  });

  it("offer to merge the marked cells, the clicked one among them", () => {
    const cell = ({ row, col }: Panel) => ({ row, col });
    const onMerge = vi.fn();
    const marked = (...panels: Panel[]) => ({
      mergeSelection: panels.map(cell),
      onMerge,
    });
    const steps: [Panel[], string[], boolean?][] = [
      [[A, B], ["Merge 2 panelsM"], false],
      [[B, C, D], ["Merge 3 panelsM"], true],
      [[B], []],
      [[A, C], []],
    ];
    for (const [panels, shown, gray] of steps) {
      const { unmount } = open(EMPTY, figureWith(), marked(...panels));
      const merge = screen.queryAllByRole("menuitem", { name: /^Merge/ });
      expect(merge.map((el) => el.textContent)).toEqual(shown);
      if (merge[0] !== undefined) {
        expect(isGray(merge[0])).toBe(gray);
        fireEvent.click(merge[0]);
      }
      unmount();
    }
    expect(onMerge).toHaveBeenCalledOnce();
  });
});

/**
 * Shown at its own size at (0, 0), with 12 px gutters and margins: columns
 * 12–394 and 406–788, rows 12–294 and 306–588.
 */
describe("in the app", () => {
  type Point = [clientX: number, clientY: number];
  const ON_IMAGE: Point = [300, 150];
  const ON_B: Point = [600, 100];
  const ON_C: Point = [100, 450];
  const ON_D: Point = [600, 450];

  const pane = () => document.querySelector<HTMLElement>(".canvas-pane")!;
  const panel = (at: string) => screen.queryByTestId(`panel-${at}`);
  const isFraming = () => screen.queryByTestId("frame-chrome") !== null;
  const annotations = () => screen.queryAllByTestId(/^anno-hit-(?!letter)/);
  const field = () => screen.getByTestId<HTMLInputElement>("anno-text-input");
  const fieldAt = () => [field().style.left, field().style.top];
  const openMenu = ([clientX, clientY]: Point) =>
    fireEvent.contextMenu(pane(), { clientX, clientY });
  // The toolbar has a Text and a Symbol too.
  const inMenu = (name: string) =>
    within(menu()!).getByRole("button", { name });
  const undo = () => fireEvent.click(screen.getByTestId("undo-btn"));
  const selected = () =>
    Array.from(
      document.querySelectorAll<HTMLElement>("[data-mode]"),
      (el) => el.dataset.testid,
    );

  async function start(state: FigureState): Promise<void> {
    const project: LoadProjectResult = {
      ok: true,
      filePath: "/figs/a.mosaic",
      file: toMosaicFile({
        state,
        canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
        appVersion: "0.0.0",
      }),
      images: state.pool.map(({ id, filePath }) => ({
        imageId: id,
        filePath,
        mime: "image/png" as const,
      })),
      missing: [],
    };
    let sendMenuEvent: ((ev: "menu:open") => void) | undefined;
    const api: Partial<MosaicApi> = {
      onMenuEvent: (cb) => {
        sendMenuEvent = cb;
        return () => {};
      },
      onAppEvent: () => () => {},
      onSelectTab: () => () => {},
      syncTabs: () => {},
      loadProject: () => Promise.resolve(project),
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
    render(<App />);
    await act(async () => {
      sendMenuEvent?.("menu:open");
      await new Promise((done) => setTimeout(done, 5));
    });
  }

  beforeEach(() => {
    vi.stubGlobal("ImageData", class {});
    vi.stubGlobal("createImageBitmap", () =>
      Promise.resolve({ width: 20, height: 10, close: () => {} }),
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    // jsdom has no pointer events.
    vi.stubGlobal("PointerEvent", MouseEvent);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("Text opens the field at the clicked point, Symbol places there", async () => {
    await start(figureWith());
    openMenu(ON_IMAGE);
    fireEvent.click(inMenu("Text"));
    expect(menu()).toBeNull();
    expect(fieldAt()).toEqual(["300px", "150px"]);
    fireEvent.change(field(), { target: { value: "hello" } });
    fireEvent.keyDown(field(), { key: "Enter" });
    openMenu(ON_B);
    fireEvent.click(inMenu("Symbol"));
    expect(annotations()).toHaveLength(2);
    // A symbol is 60 px large, around its point.
    expect(annotations()[1]!.style).toMatchObject({
      left: "570px",
      top: "70px",
    });
  });

  it("in Frame mode, the field in the image's middle takes the mouse", async () => {
    await start(figureWith({ zoom: 4 }));
    openMenu(ON_IMAGE);
    fireEvent.click(item("Adjust framing"));
    expect(isFraming()).toBe(true);
    openMenu(ON_IMAGE);
    fireEvent.click(inMenu("Text"));
    expect(fieldAt()).toEqual(["300px", "150px"]);
    fireEvent.keyDown(field(), { key: "Escape" });
    openMenu(ON_D);
    fireEvent.click(inMenu("Text"));
    // Of columns 12–394 and rows 12–294.
    expect(fieldAt()).toEqual(["203px", "153px"]);
    const pan = () => document.querySelector(".prop-readout dd")!.textContent;
    const before = pan();
    fireEvent.pointerDown(field(), { button: 0, clientX: 210, clientY: 160 });
    fireEvent.pointerMove(window, { clientX: 260, clientY: 160 });
    fireEvent.pointerUp(window, { clientX: 260, clientY: 160 });
    expect(pan()).toBe(before);
    fireEvent.change(field(), { target: { value: "hello" } });
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(annotations()).toHaveLength(1);
    expect(isFraming()).toBe(true);
    openMenu(ON_D);
    fireEvent.click(item("Done framing"));
    expect(isFraming()).toBe(false);
    expect(selected()).toEqual(["panel-0-0"]);
    openMenu(ON_IMAGE);
    fireEvent.click(button("Stretch"));
    expect(isGray(item("Adjust framing"))).toBe(true);
  });

  it("Scale bar calibrates first when it has to, in a step of its own", async () => {
    await start(figureWith());
    openMenu(ON_IMAGE);
    fireEvent.click(inMenu("Scale bar"));
    expect(annotations()).toHaveLength(0);
    const canvas = screen.getByTestId("calibration-canvas");
    fireEvent.click(canvas, { clientX: 10, clientY: 10 });
    fireEvent.click(canvas, { clientX: 90, clientY: 10 });
    fireEvent.click(screen.getByTestId("calibration-save"));
    expect(annotations()).toHaveLength(1);
    undo();
    expect(annotations()).toHaveLength(0);
    // Undo left the calibration, so now it asks nothing.
    openMenu(ON_IMAGE);
    fireEvent.click(inMenu("Scale bar"));
    expect(screen.queryByTestId("calibration-modal")).toBeNull();
    expect(annotations()).toHaveLength(1);
    openMenu(ON_IMAGE);
    fireEvent.click(item("Calibrate scale…"));
    expect(screen.getByTestId("calibration-modal")).toBeTruthy();
    fireEvent.click(screen.getByTestId("calibration-cancel"));
    expect(annotations()).toHaveLength(1);
  });

  it("merges and unmerges, and leaves no old panel selected", async () => {
    await start(figureWith());
    for (const at of ["0-0", "0-1"]) {
      fireEvent.click(panel(at)!, { shiftKey: true });
    }
    openMenu(ON_B);
    fireEvent.click(item("Merge 2 panels"));
    expect(panel("0-1")).toBeNull();
    undo();
    expect(panel("0-1")).not.toBeNull();
    expect(selected()).toEqual([]);
    fireEvent.click(screen.getByTestId("redo-btn"));
    openMenu(ON_B);
    fireEvent.click(item("Unmerge"));
    expect(panel("0-1")).not.toBeNull();
    undo();
    expect(selected()).toEqual([]);
  });

  it("hides, shows, deletes and restores a panel", async () => {
    await start(figureWith());
    const isHidden = () => panel("1-0")!.dataset.hidden;
    const choose = (name: string) => {
      openMenu(ON_C);
      fireEvent.click(item(name));
    };
    choose("Hide panel");
    expect(isHidden()).toBe("true");
    choose("Show panel");
    expect(isHidden()).not.toBe("true");
    choose("Delete panel");
    expect(panel("1-0")).toBeNull();
    choose("Restore panel");
    expect(panel("1-0")).not.toBeNull();
  });

  it("the sidebar's Reset says all it resets", async () => {
    await start(figureWith());
    fireEvent.click(panel("0-0")!);
    expect(button("Reset").title).toBe(`${RESET_TOOLTIP} (0)`);
  });
});
