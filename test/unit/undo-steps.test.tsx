// @vitest-environment jsdom
import type { Dispatch } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { App } from "../../src/renderer/App";
import { LetterAnnoForm } from "../../src/renderer/components/Properties/LetterAnnoForm";
import { MultiAnnoForm } from "../../src/renderer/components/Properties/MultiAnnoForm";
import { ScalebarAnnoForm } from "../../src/renderer/components/Properties/ScalebarAnnoForm";
import { SymbolAnnoForm } from "../../src/renderer/components/Properties/SymbolAnnoForm";
import { TextAnnoForm } from "../../src/renderer/components/Properties/TextAnnoForm";
import {
  useFieldCommit,
  type FieldCommit,
} from "../../src/renderer/hooks/useFieldCommit";
import type {
  ScaleBarAnnotation,
  SymbolAnnotation,
  TextAnnotation,
} from "../../src/renderer/model/annotations";
import type { FigureAction } from "../../src/renderer/model/figure-actions";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import { toMosaicFile } from "../../src/renderer/model/serialize";
import { useHistoryReducer } from "../../src/renderer/state/use-history-reducer";
import type { LoadProjectResult, MosaicApi } from "../../src/preload/api";

function label(id: string, x: number, y: number): TextAnnotation {
  return {
    id,
    kind: "text",
    z: 1,
    x,
    y,
    text: "hello",
    font: "Arial",
    sizePt: 12,
    bold: false,
    italic: false,
    color: "#000000",
  };
}

const SYMBOL: SymbolAnnotation = {
  id: "s1",
  kind: "symbol",
  z: 1,
  symbolId: "shape-square",
  x: 600,
  y: 450,
  sizePx: 40,
  rotationDeg: 0,
  color: "#000000",
  strokeWidthPx: 2,
  fillMode: "outlined",
  strokeStyle: "solid",
};

const undo = () =>
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
const button = (name: string) => screen.getByRole("button", { name });
const field = (name: string) =>
  screen.getByLabelText<HTMLInputElement>(name, { selector: "input,select" });
const enter = (name: string, value: string) =>
  fireEvent.change(field(name), { target: { value } });
const pressed = (name: string) => button(name).getAttribute("aria-pressed");

describe("a sidebar change that is complete at once is its own undo step", () => {
  type Form = (
    state: FigureState,
    dispatch: Dispatch<FigureAction>,
    commit: FieldCommit,
  ) => JSX.Element;

  function Sidebar({ start, form }: { start: FigureState; form: Form }) {
    const [state, dispatch, history] = useHistoryReducer(start);
    const commit = useFieldCommit(history.commit, 400, history.commitPause);
    return (
      <>
        <button type="button" onClick={history.undo}>
          Undo
        </button>
        <button type="button" onClick={history.redo}>
          Redo
        </button>
        {(start.annotations.length === 0 || state.annotations.length > 0) &&
          form(state, dispatch, commit)}
      </>
    );
  }

  function show(annotations: FigureState["annotations"], form: Form): void {
    const start = { ...initialFigureState(), annotations };
    render(<Sidebar start={start} form={form} />);
  }

  const showLabel = () =>
    show([label("t1", 0, 0)], (s, dispatch, commit) => (
      <TextAnnoForm
        anno={s.annotations[0] as TextAnnotation}
        dispatch={dispatch}
        commit={commit}
      />
    ));

  const showSymbol = () =>
    show([SYMBOL], (s, dispatch, commit) => (
      <SymbolAnnoForm
        anno={s.annotations[0] as SymbolAnnotation}
        dispatch={dispatch}
        commit={commit}
      />
    ));

  function showScaleBar(): void {
    const bar: ScaleBarAnnotation = {
      id: "b1",
      kind: "scalebar",
      z: 1,
      panelId: "p1",
      lengthValue: 100,
      lengthUnit: "um",
    };
    show([bar], (s, dispatch, commit) => (
      <ScalebarAnnoForm
        anno={s.annotations[0] as ScaleBarAnnotation}
        dispatch={dispatch}
        commit={commit}
      />
    ));
  }

  const showLetter = () =>
    show([], (s, dispatch, commit) => (
      <LetterAnnoForm
        panelId={s.panels[0]!.id}
        override={s.letterOverrides[s.panels[0]!.id]}
        derivedText="A"
        globalLetters={s.globalStyle.letters}
        dispatch={dispatch}
        commit={commit}
      />
    ));

  const showLabels = () =>
    show([label("t1", 0, 0), label("t2", 50, 50)], (s, dispatch, commit) => (
      <MultiAnnoForm
        selectedAnnos={s.annotations}
        dispatch={dispatch}
        commit={commit}
        onBulkRemove={() => {}}
      />
    ));

  /** Drags through two colors, as the picker reports them. */
  function pickRed(): void {
    enter("Color", "#800000");
    enter("Color", "#ff0000");
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  it("Bold on a label stays when its color is undone", () => {
    showLabel();
    fireEvent.click(button("Bold"));
    pickRed();
    undo();
    expect(field("Color").value).toBe("#000000");
    expect(pressed("Bold")).toBe("true");
    undo();
    expect(pressed("Bold")).toBe("false");
  });

  const text = () =>
    screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Text" });
  const write = (value: string) =>
    fireEvent.input(text(), { target: { value } });

  it("a label left without words is gone, in the step that emptied it", () => {
    vi.useFakeTimers();
    showLabel();
    fireEvent.click(button("Bold"));
    write(" ");
    // A pause in the typing: the caret is still in the field.
    act(() => void vi.advanceTimersByTime(1000));
    expect(text().value).toBe(" ");
    fireEvent.blur(text());
    expect(screen.queryByLabelText("Text")).toBeNull();
    undo();
    expect(text().value).toBe("hello");
    expect(pressed("Bold")).toBe("true");
    fireEvent.click(button("Redo"));
    expect(screen.queryByLabelText("Text")).toBeNull();
  });

  it("a label can be emptied and written anew, in one step", () => {
    vi.useFakeTimers();
    showLabel();
    write("");
    act(() => void vi.advanceTimersByTime(1000));
    write("bye");
    fireEvent.blur(text());
    expect(text().value).toBe("bye");
    undo();
    expect(text().value).toBe("hello");
  });

  it("removing a label's background stays when its color is undone", () => {
    showLabel();
    enter("Background", "#00ff00");
    fireEvent.blur(field("Background"));
    fireEvent.click(button("Background transparent"));
    pickRed();
    undo();
    expect(field("Color").value).toBe("#000000");
    expect(pressed("Background transparent")).toBe("true");
    undo();
    expect(field("Background").value).toBe("#00ff00");
  });

  it("a symbol's shape stays when its color is undone", () => {
    showSymbol();
    fireEvent.click(button("Circle"));
    pickRed();
    undo();
    expect(field("Color").value).toBe("#000000");
    expect(pressed("Circle")).toBe("true");
    undo();
    expect(pressed("Square")).toBe("true");
  });

  it("a scale bar's unit and corner are undone one at a time, after its length", () => {
    showScaleBar();
    enter("Unit", "mm");
    fireEvent.click(button("Top-left"));
    enter("Length", "20");
    undo();
    expect(field("Length").value).toBe("100");
    expect(pressed("Top-left")).toBe("true");
    undo();
    expect(pressed("Top-left")).toBe("false");
    expect(field("Unit").value).toBe("mm");
    undo();
    expect(field("Unit").value).toBe("um");
  });

  it("Bold on a letter stays when its color is undone", () => {
    showLetter();
    const before = pressed("Bold");
    fireEvent.click(button("Bold"));
    const after = pressed("Bold");
    expect(after).not.toBe(before);
    const color = field("Color").value;
    pickRed();
    undo();
    expect(field("Color").value).toBe(color);
    expect(pressed("Bold")).toBe(after);
    undo();
    expect(pressed("Bold")).toBe(before);
  });

  it("typing a letter's text is one step, and so is Reset to global", () => {
    showLetter();
    enter("Text", "X");
    enter("Text", "X1");
    fireEvent.blur(field("Text"));
    fireEvent.click(button("Reset to global"));
    pickRed();
    undo();
    expect(field("Text").value).toBe("");
    undo();
    expect(field("Text").value).toBe("X1");
    undo();
    expect(field("Text").value).toBe("");
  });

  it("Bold and Italic for several labels stay when their color is undone", () => {
    showLabels();
    const isOn = (name: string) =>
      button(name).className.includes("btn-primary");
    fireEvent.click(button("Bold"));
    fireEvent.click(button("Italic"));
    pickRed();
    undo();
    expect(field("Color").value).toBe("#000000");
    expect([isOn("Bold"), isOn("Italic")]).toEqual([true, true]);
    undo();
    expect([isOn("Bold"), isOn("Italic")]).toEqual([true, false]);
    undo();
    expect(isOn("Bold")).toBe(false);
  });
});

describe("a gutter edit or a drag on the canvas is one undo step", () => {
  beforeEach(async () => {
    const blank = initialFigureState();
    const project: LoadProjectResult = {
      ok: true,
      filePath: "/figs/a.mosaic",
      file: toMosaicFile({
        state: {
          ...blank,
          pool: [
            {
              id: "img1",
              filename: "a.png",
              filePath: "/figs/a.png",
              mime: "image/png",
              width: 200,
              height: 100,
              bitDepth: 8,
            },
          ],
          panels: blank.panels.map((p, i) =>
            i === 0
              ? { ...p, imageId: "img1", transform: DEFAULT_TRANSFORM }
              : p,
          ),
          annotations: [label("t1", 100, 100), label("t2", 100, 200), SYMBOL],
        },
        canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
        appVersion: "0.0.0",
      }),
      images: [{ imageId: "img1", filePath: "/figs/a.png", mime: "image/png" }],
      missing: [],
    };
    let openMenu: ((ev: "menu:open") => void) | undefined;
    const api: Partial<MosaicApi> = {
      onMenuEvent: (cb) => {
        openMenu = cb;
        return () => {};
      },
      onAppEvent: () => () => {},
      onSelectTab: () => () => {},
      syncTabs: () => {},
      loadProject: () => Promise.resolve(project),
      loadWorkingCopy: () => new Promise(() => {}),
    };
    vi.stubGlobal("api", api);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe(): void {}
        disconnect(): void {}
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    // jsdom has no pointer events and no pointer capture.
    vi.stubGlobal("PointerEvent", MouseEvent);
    Object.assign(Element.prototype, {
      setPointerCapture: () => {},
      hasPointerCapture: () => false,
    });
    render(<App />);
    await act(async () => {
      openMenu?.("menu:open");
      await new Promise((done) => setTimeout(done));
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(Element.prototype, "setPointerCapture");
    Reflect.deleteProperty(Element.prototype, "hasPointerCapture");
  });

  const at = (testId: string) => {
    const { left, top, width, height } = screen.getByTestId(testId).style;
    return { left, top, width, height };
  };
  const toggleOuterGutter = () => fireEvent.click(field("Outer gutter"));

  type Point = [x: number, y: number];
  type End = "pointerUp" | "pointerCancel";
  const ENDS: End[] = ["pointerUp", "pointerCancel"];

  /** Shift keeps the alignment guides from pulling the object elsewhere. */
  function drag(testId: string, from: Point, to: Point, end: End): void {
    const el = screen.getByTestId(testId);
    const point = ([clientX, clientY]: Point) => ({
      clientX,
      clientY,
      button: 0,
    });
    fireEvent.pointerDown(el, point(from));
    const half: Point = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
    fireEvent.pointerMove(el, { ...point(half), shiftKey: true });
    fireEvent.pointerMove(el, { ...point(to), shiftKey: true });
    fireEvent[end](el, point(to));
  }

  it("dragging through gutter colors is one step", () => {
    enter("Gutter color", "#111111");
    enter("Gutter color", "#222222");
    enter("Gutter color", "#333333");
    fireEvent.blur(field("Gutter color"));
    toggleOuterGutter();
    undo();
    expect(field("Gutter color").value).toBe("#333333");
    undo();
    expect(field("Gutter color").value).toBe("#ffffff");
  });

  it("typing a gutter width is one step", () => {
    enter("Gutter (pixels)", "2");
    enter("Gutter (pixels)", "24");
    fireEvent.blur(field("Gutter (pixels)"));
    toggleOuterGutter();
    undo();
    expect(field("Gutter (pixels)").value).toBe("24");
    undo();
    expect(field("Gutter (pixels)").value).toBe("12");
  });

  it.each([
    ["between columns", "track-handle-col-0", [400, 100], [300, 100]],
    ["between rows", "track-handle-row-0", [100, 300], [100, 200]],
  ] as [string, string, Point, Point][])(
    "dragging a gutter %s is one step, however the drag ends",
    (_, handle, from, to) => {
      for (const end of ENDS) {
        const start = at("panel-0-0");
        drag(handle, from, to, end);
        const dragged = at("panel-0-0");
        expect(dragged).not.toEqual(start);
        toggleOuterGutter();
        undo();
        expect(at("panel-0-0")).toEqual(dragged);
        undo();
        expect(at("panel-0-0")).toEqual(start);
      }
    },
  );

  it.each(ENDS)(
    "a moved label stays moved when a later rotation of an image is undone (%s)",
    (end) => {
      const start = at("anno-hit-t1");
      drag("anno-hit-t1", [105, 105], [155, 135], end);
      const moved = at("anno-hit-t1");
      expect(parseFloat(moved.left) - parseFloat(start.left)).toBeCloseTo(50);
      expect(parseFloat(moved.top) - parseFloat(start.top)).toBeCloseTo(30);
      fireEvent.click(screen.getByTestId("panel-0-0"));
      // The sidebar still shows the label, so rotate with the shortcut.
      fireEvent.keyDown(window, { key: "r" });
      undo();
      expect(at("anno-hit-t1")).toEqual(moved);
      undo();
      expect(at("anno-hit-t1")).toEqual(start);
    },
  );

  it("labels moved together go back together, in a step of their own", () => {
    const both = () => [at("anno-hit-t1"), at("anno-hit-t2")];
    const start = both();
    fireEvent.pointerDown(screen.getByTestId("anno-hit-t1"), { button: 0 });
    fireEvent.pointerUp(screen.getByTestId("anno-hit-t1"));
    fireEvent.pointerDown(screen.getByTestId("anno-hit-t2"), {
      button: 0,
      shiftKey: true,
    });
    fireEvent.pointerUp(screen.getByTestId("anno-hit-t2"));
    drag("anno-hit-t1", [105, 105], [155, 135], "pointerUp");
    const moved = both();
    expect(moved[0]).not.toEqual(start[0]);
    expect(moved[1]).not.toEqual(start[1]);
    toggleOuterGutter();
    undo();
    expect(both()).toEqual(moved);
    undo();
    expect(both()).toEqual(start);
  });

  // The symbol is centered on (600, 450); its corner handle is dragged away
  // from there, and its rotate handle from above it to its right.
  it.each([
    ["resizing", "anno-symbol-handle-br", "Size (px)", [620, 470], [650, 500]],
    [
      "rotating",
      "anno-symbol-handle-rotate",
      "Rotation (deg)",
      [600, 400],
      [650, 450],
    ],
  ] as [string, string, string, Point, Point][])(
    "%s a symbol is a step of its own, however the drag ends",
    (_, handle, name, from, to) => {
      for (const end of ENDS) {
        fireEvent.pointerDown(screen.getByTestId("anno-hit-s1"), { button: 0 });
        fireEvent.pointerUp(screen.getByTestId("anno-hit-s1"));
        const start = field(name).value;
        drag(handle, from, to, end);
        const dragged = field(name).value;
        expect(dragged).not.toBe(start);
        toggleOuterGutter();
        undo();
        expect(field(name).value).toBe(dragged);
        undo();
        expect(field(name).value).toBe(start);
      }
    },
  );
});
