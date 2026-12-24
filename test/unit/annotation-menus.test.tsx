// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { App } from "../../src/renderer/App";
import {
  DocumentMenu,
  type MenuEnv,
} from "../../src/renderer/components/ContextMenu/DocumentMenu";
import type { MenuTarget } from "../../src/renderer/interaction/intents";
import type {
  Annotation,
  ScaleBarAnnotation,
  SymbolAnnotation,
  TextAnnotation,
} from "../../src/renderer/model/annotations";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { toMosaicFile } from "../../src/renderer/model/serialize";
import { useHistoryReducer } from "../../src/renderer/state/use-history-reducer";
import type { MosaicApi } from "../../src/preload/api";

// Read once on import, for the glyph of the Delete key.
vi.hoisted(() =>
  Object.defineProperty(navigator, "userAgent", { value: "Macintosh" }),
);

const label = (id: string, y = 100): TextAnnotation => ({
  id,
  kind: "text",
  z: 5,
  x: 100,
  y,
  text: "hello",
  font: "Arial",
  sizePt: 12,
  bold: false,
  italic: false,
  color: "#ff0000",
});

const symbol = (symbolId: string): SymbolAnnotation => ({
  id: "s1",
  kind: "symbol",
  z: 1,
  symbolId,
  x: 600,
  y: 100,
  sizePx: 40,
  rotationDeg: 0,
  color: "#0000ff",
  strokeWidthPx: 2,
  fillMode: "outlined",
  strokeStyle: "solid",
});

const bar = (id: string): ScaleBarAnnotation => ({
  id,
  kind: "scalebar",
  z: 10,
  panelId: "p1",
  lengthValue: 100,
  lengthUnit: "um",
});

const menu = () => screen.queryByRole("menu");
const item = (name: string) => screen.getByRole("menuitem", { name });
const inMenu = (selector: string) =>
  menu()!.querySelector<HTMLInputElement>(selector)!;
const words = () => inMenu("textarea");
const color = () => inMenu("input[type=color]");
const button = (name: string) => inMenu(`button[aria-label="${name}"]`);
const type = (text: string) =>
  fireEvent.input(words(), { target: { value: text } });
const pick = (hex: string) =>
  fireEvent.input(color(), { target: { value: hex } });

/** The menu's controls in their order; an item with its shortcut. */
const controls = () =>
  Array.from(menu()!.querySelectorAll("button, input, textarea")).map(
    (el) => el.getAttribute("aria-label") ?? el.textContent,
  );

describe("the items and their undo steps", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  let annotations: readonly Annotation[];
  const shown = <A extends Annotation>(index = 0) => annotations[index] as A;

  function Page({
    start,
    target,
  }: {
    start: Annotation[];
    target: MenuTarget;
  }) {
    const [state, dispatch, history] = useHistoryReducer({
      ...initialFigureState(),
      annotations: start,
    });
    annotations = state.annotations;
    return (
      <>
        <button type="button" onClick={history.undo}>
          Undo
        </button>
        <DocumentMenu
          menu={{ target, x: 0, y: 0, fx: 0, fy: 0 }}
          env={{ state, dispatch } as MenuEnv}
          onClose={() => {}}
          onSettle={history.commit}
        />
      </>
    );
  }
  const undo = () => fireEvent.click(screen.getByText("Undo"));

  function open(...start: Annotation[]): void {
    const [first] = start as [Annotation];
    const target: MenuTarget =
      start.length === 1
        ? { kind: first.kind, annotationId: first.id }
        : { kind: "annotations", annotationIds: start.map((a) => a.id) };
    render(<Page start={start} target={target} />);
  }

  const COLOR = ["Color", "Color hex"];
  const SIZE = ["Decrease size", "Size", "Increase size"];
  const COMMANDS = ["Duplicate", "Delete⌫"];
  it.each<[string, Annotation[], string[]]>([
    [
      "a label",
      [label("t1")],
      ["Text", "Bold", "Italic", ...SIZE, ...COLOR, "Halo", ...COMMANDS],
    ],
    [
      "a closed shape",
      [symbol("shape-square")],
      [...COLOR, ...SIZE, "Outlined", "Filled", ...COMMANDS],
    ],
    [
      "an open shape",
      [symbol("arrow-line-right")],
      [...COLOR, ...SIZE, ...COMMANDS],
    ],
    [
      "a scale bar and a label",
      [bar("b1"), label("t1")],
      [...COLOR, "Duplicate", "Delete all⌫"],
    ],
    ["scale bars", [bar("b1"), bar("b2")], ["Delete all⌫"]],
  ])("shows what applies to %s, in the design's order", (_, start, names) => {
    open(...start);
    expect(controls()).toEqual(names);
  });

  it("an edit of the words is one step, however long it takes", () => {
    vi.useFakeTimers();
    open(label("t1"));
    for (const text of ["c", "ce", "cell"]) {
      type(text);
      act(() => {
        vi.advanceTimersByTime(1000);
      });
    }
    fireEvent.click(button("Bold"));
    expect(shown()).toMatchObject({ text: "cell", bold: true });
    undo();
    expect(shown()).toMatchObject({ text: "cell", bold: false });
    undo();
    expect(shown()).toMatchObject({ text: "hello" });
  });

  it("keeps a label without words, as the sidebar does", () => {
    open(label("t1"));
    type("");
    expect(shown()).toMatchObject({ id: "t1", text: "" });
  });

  it("each click on a label's control is a step", () => {
    open(label("t1"));
    fireEvent.click(button("Italic"));
    fireEvent.click(button("Increase size"));
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Halo" }));
    expect(shown()).toMatchObject({ italic: true, sizePt: 13, halo: true });
    undo();
    expect(shown<TextAnnotation>().halo).not.toBe(true);
    undo();
    expect(shown()).toMatchObject({ italic: true, sizePt: 12 });
    undo();
    expect(shown()).toMatchObject({ italic: false });
  });

  it("restyles a symbol", () => {
    open(symbol("shape-square"));
    fireEvent.click(screen.getByRole("button", { name: "Filled" }));
    // Already filled: no step.
    fireEvent.click(screen.getByRole("button", { name: "Filled" }));
    fireEvent.click(button("Increase size"));
    pick("#00aa00");
    pick("#00bb00");
    fireEvent.change(color());
    expect(shown()).toMatchObject({
      fillMode: "filled",
      sizePx: 44,
      color: "#00bb00",
    });
    undo();
    expect(shown()).toMatchObject({ sizePx: 44, color: "#0000ff" });
    undo();
    expect(shown()).toMatchObject({ fillMode: "filled", sizePx: 40 });
    undo();
    expect(shown()).toMatchObject({ fillMode: "outlined" });
  });

  it("colors the text and symbols of several in one step", () => {
    open(bar("b1"), label("t1"), symbol("shape-square"));
    expect(color().value).toBe("#ff0000");
    pick("#00aa00");
    pick("#00bb00");
    fireEvent.change(color());
    expect(annotations).toEqual([
      bar("b1"),
      { ...label("t1"), color: "#00bb00" },
      { ...symbol("shape-square"), color: "#00bb00" },
    ]);
    undo();
    expect(shown(1)).toMatchObject({ color: "#ff0000" });
    expect(shown(2)).toMatchObject({ color: "#0000ff" });
  });
});

describe("Duplicate and Delete in the app", () => {
  const BLANK = initialFigureState();
  // 800 × 600, shown at its own size at (0, 0); "t3" is on the panel at the
  // top right.
  const STATE: FigureState = {
    ...BLANK,
    annotations: [
      label("t1", 100),
      label("t2", 200),
      { ...label("t3"), x: 600, panelId: BLANK.panels[1]!.id },
    ],
  };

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
            state: STATE,
            canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
            appVersion: "0.0.0",
          }),
          images: [],
          missing: [],
        }),
    };
    vi.stubGlobal("api", api);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    // jsdom has no pointer events and no pointer capture.
    vi.stubGlobal("PointerEvent", MouseEvent);
    Object.assign(Element.prototype, {
      setPointerCapture: () => {},
      hasPointerCapture: () => false,
    });
    render(<App />);
    await act(async () => {
      sendMenuEvent?.("menu:open");
      await new Promise((done) => setTimeout(done, 5));
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(Element.prototype, "setPointerCapture");
    Reflect.deleteProperty(Element.prototype, "hasPointerCapture");
  });

  const hit = (id: string) => screen.getByTestId(`anno-hit-${id}`);
  const ids = (prefix: string) =>
    screen
      .queryAllByTestId(new RegExp(`^${prefix}-(?!letter)`))
      .map((el) => el.dataset.testid!.slice(prefix.length + 1));
  const labels = () => ids("anno-hit");
  const selected = () => ids("anno-selection-chrome");
  const press = (key: string, shiftKey = false) =>
    fireEvent.keyDown(window, { key, shiftKey, metaKey: key === "z" });

  function select(...labelIds: string[]): void {
    labelIds.forEach((id, i) => {
      fireEvent.pointerDown(hit(id), { shiftKey: i > 0 });
      fireEvent.pointerUp(hit(id));
    });
  }
  function openMenu(id: string): void {
    const { left, top } = hit(id).style;
    fireEvent.contextMenu(hit(id), {
      clientX: parseFloat(left) + 2,
      clientY: parseFloat(top) + 2,
    });
  }

  it("Duplicate copies the label as just typed, and selects the copy", () => {
    openMenu("t1");
    type("cell");
    fireEvent.click(item("Duplicate"));
    expect(menu()).toBeNull();
    const [copy] = selected() as [string];
    expect(labels()).toEqual(["t1", "t2", "t3", copy]);
    expect(hit(copy).style).toMatchObject({ left: "112px", top: "112px" });
    openMenu(copy);
    expect(words().value).toBe("cell");
    press("z");
    expect(labels()).toEqual(["t1", "t2", "t3"]);
    openMenu("t1");
    expect(words().value).toBe("cell");
    press("z");
    expect(words().value).toBe("hello");
  });

  it("Duplicate leaves out a label on a hidden panel", () => {
    const [backdrop] = screen.getAllByTestId(/^annotation-backdrop/);
    const clickPanel = () => {
      const at = { clientX: 700, clientY: 200 };
      fireEvent.pointerDown(backdrop!, at);
      fireEvent.pointerUp(backdrop!, at);
    };
    clickPanel();
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    press("z");
    select("t1", "t3");
    press("z", true);
    expect(labels()).toEqual(["t1", "t2"]);
    openMenu("t1");
    fireEvent.click(item("Duplicate"));
    const [copy] = selected();
    clickPanel();
    fireEvent.click(screen.getByRole("button", { name: "Show" }));
    expect(labels()).toEqual(["t1", "t2", "t3", copy]);
  });

  it("Delete all removes them in one step, apart from their color", () => {
    select("t1", "t2");
    openMenu("t2");
    pick("#00bb00");
    fireEvent.click(item("Delete all"));
    expect(menu()).toBeNull();
    expect(labels()).toEqual(["t3"]);
    press("z");
    expect(labels()).toEqual(["t1", "t2", "t3"]);
    expect(selected()).toEqual([]);
    openMenu("t1");
    expect(color().value).toBe("#00bb00");
  });

  it("Delete removes the label the menu is about", () => {
    select("t2");
    openMenu("t1");
    fireEvent.click(item("Delete"));
    expect(labels()).toEqual(["t2", "t3"]);
    expect(selected()).toEqual([]);
  });
});
