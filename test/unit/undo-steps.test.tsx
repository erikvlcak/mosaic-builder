// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import type { MosaicApi } from "../../src/preload/api";
import type { MenuTarget } from "../../src/renderer/interaction/intents";
import type {
  Annotation,
  SymbolAnnotation,
} from "../../src/renderer/model/annotations";
import { initialFigureState } from "../../src/renderer/model/figure-state";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import { openInApp, settingsOf, settled, stubBrowser } from "../helpers/app";
import { image, label } from "../helpers/figures";
import { menu, renderMenu } from "../helpers/menus";

const SYMBOL: SymbolAnnotation = {
  id: "s1",
  kind: "symbol",
  z: 1,
  symbolId: "shape-square",
  x: 600,
  y: 450,
  sizePx: 40,
  rotationDeg: 0,
  style: { fillMode: "outlined" },
};

const undo = () =>
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
const button = (name: string) => screen.getByRole("button", { name });
const field = (name: string) =>
  screen.getByLabelText<HTMLInputElement>(name, { selector: "input,select" });
const enter = (name: string, value: string) =>
  fireEvent.input(field(name), { target: { value } });
const pressed = (name: string) => button(name).getAttribute("aria-pressed");

describe("a change in an element's window that is complete at once is its own undo step", () => {
  const image1 = image("img1");
  const blank = initialFigureState();
  const [first, ...others] = blank.panels;

  function show(target: MenuTarget, annotations: Annotation[]): void {
    const calibration = {
      unit: "um",
      pixelsPerUnit: 1,
      source: "manual",
    } as const;
    renderMenu({
      target,
      start: {
        ...blank,
        pool: [{ ...image1, calibration }],
        panels: [
          { ...first!, imageId: image1.id, transform: DEFAULT_TRANSFORM },
          ...others,
        ],
        annotations,
      },
      env: { hasPicture: () => true },
      onState: () => {},
    });
  }

  const showLabel = () =>
    show({ kind: "text", annotationId: "t1" }, [label("t1", 0, 0)]);
  const showSymbol = () =>
    show({ kind: "symbol", annotationId: "s1" }, [SYMBOL]);
  const showScaleBar = () =>
    show({ kind: "scalebar", annotationId: "b1" }, [
      {
        id: "b1",
        kind: "scalebar",
        z: 1,
        panelId: first!.id,
        lengthValue: 100,
        lengthUnit: "um",
      },
    ]);
  const showLetter = () => show({ kind: "letter", panelId: first!.id }, []);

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

  it("removing a label's background stays when its color is undone", () => {
    showLabel();
    enter("Background hex", "#00ff00");
    fireEvent.click(button("Background transparent"));
    pickRed();
    undo();
    expect(field("Color").value).toBe("#000000");
    expect(pressed("Background transparent")).toBe("true");
    undo();
    expect(field("Background hex").value).toBe("#00ff00");
    undo();
    expect(pressed("Background transparent")).toBe("true");
  });

  const text = () =>
    screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Text" });
  function write(value: string): void {
    act(() => text().focus());
    fireEvent.input(text(), { target: { value } });
  }
  /** For another field of the window. */
  const leaveText = () => act(() => field("Color").focus());

  it("a label left without words is gone, in the step that emptied it", () => {
    vi.useFakeTimers();
    showLabel();
    fireEvent.click(button("Bold"));
    write(" ");
    // A pause in the typing: the caret is still in the field.
    act(() => void vi.advanceTimersByTime(1000));
    expect(text().value).toBe(" ");
    leaveText();
    expect(menu()).toBeNull();
    undo();
    expect(text().value).toBe("hello");
    expect(pressed("Bold")).toBe("true");
    fireEvent.click(button("Redo"));
    expect(menu()).toBeNull();
  });

  it("a label can be emptied and written anew, in one step", () => {
    vi.useFakeTimers();
    showLabel();
    write("");
    act(() => void vi.advanceTimersByTime(1000));
    write("bye");
    leaveText();
    expect(text().value).toBe("bye");
    undo();
    expect(text().value).toBe("hello");
  });

  /** The whole window loses the focus: the caret stays in the field. */
  function switchApp(): void {
    const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    act(() => {
      text().dispatchEvent(new Event("change", { bubbles: true }));
    });
    fireEvent.blur(text());
    hasFocus.mockRestore();
  }

  it("an emptied label waits while its new text is copied from another app", () => {
    showLabel();
    write("");
    switchApp();
    expect(text().value).toBe("");
    write("bye");
    leaveText();
    undo();
    expect(text().value).toBe("hello");
  });

  it("a label still empty when its field is left goes then, in one step", () => {
    showLabel();
    write("");
    switchApp();
    leaveText();
    expect(menu()).toBeNull();
    undo();
    expect(text().value).toBe("hello");
  });

  it("a symbol's fill stays when its color is undone", () => {
    showSymbol();
    fireEvent.click(button("Filled"));
    pickRed();
    undo();
    expect(field("Color").value).toBe("#000000");
    expect(pressed("Filled")).toBe("true");
    undo();
    expect(pressed("Outlined")).toBe("true");
  });

  it("a symbol's shape stays when its color is undone", () => {
    showSymbol();
    fireEvent.click(button("Star"));
    pickRed();
    undo();
    expect(field("Color").value).toBe("#000000");
    expect(pressed("Star")).toBe("true");
    undo();
    expect(pressed("Square")).toBe("true");
  });

  it("a scale bar's unit and corner are undone one at a time, after its length", () => {
    showScaleBar();
    fireEvent.change(field("Unit"), { target: { value: "mm" } });
    fireEvent.click(button("Top-left"));
    enter("Length", "20");
    undo();
    // The 100 µm from before, in mm.
    expect(field("Length").value).toBe("0.1");
    expect(pressed("Top-left")).toBe("true");
    undo();
    expect(pressed("Top-left")).toBe("false");
    expect(field("Unit").value).toBe("mm");
    undo();
    expect(field("Unit").value).toBe("um");
  });

  it("stepping through a scale bar's length is one step, whatever its pace", () => {
    vi.useFakeTimers();
    showScaleBar();
    act(() => field("Length").focus());
    for (const value of ["101", "102", "103"]) {
      enter("Length", value);
      act(() => {
        // The arrows of the field send one with every step.
        field("Length").dispatchEvent(new Event("change", { bubbles: true }));
        vi.advanceTimersByTime(1000);
      });
    }
    act(() => field("Unit").focus());
    fireEvent.click(button("Top-left"));
    undo();
    expect(field("Length").value).toBe("103");
    undo();
    expect(field("Length").value).toBe("100");
  });

  it("Bold on a letter stays when its color is undone", () => {
    showLetter();
    fireEvent.click(button("Bold"));
    pickRed();
    undo();
    expect(field("Color").value).toBe("#ffffff");
    expect(pressed("Bold")).toBe("false");
    undo();
    expect(pressed("Bold")).toBe("true");
  });

  it("Bold and Italic for several labels stay when their color is undone", () => {
    show({ kind: "annotations", annotationIds: ["t1", "t2"] }, [
      label("t1", 0, 0),
      label("t2", 0, 50),
    ]);
    const both = () => [pressed("Bold"), pressed("Italic")];
    fireEvent.click(button("Bold"));
    fireEvent.click(button("Italic"));
    pickRed();
    undo();
    expect(field("Color").value).toBe("#000000");
    expect(both()).toEqual(["true", "true"]);
    undo();
    expect(both()).toEqual(["true", "false"]);
    undo();
    expect(both()).toEqual(["false", "false"]);
  });

  it("typing a letter's text is one step, and so is its Reset", () => {
    showLetter();
    pickRed();
    fireEvent.click(button("Reset this letter"));
    enter("Text", "X");
    enter("Text", "X1");
    undo();
    expect(field("Text").value).toBe("");
    expect(field("Color").value).toBe("#ffffff");
    undo();
    expect(field("Color").value).toBe("#ff0000");
    undo();
    expect(field("Color").value).toBe("#ffffff");
  });
});

describe("a visit to Figure settings or a drag on the canvas is one undo step", () => {
  stubBrowser();
  const saveProject = vi.fn<MosaicApi["saveProject"]>();
  beforeEach(async () => {
    saveProject.mockReset().mockResolvedValue({
      ok: true,
      filePath: "/figs/a.mosaic",
      version: "v2",
    });
    const blank = initialFigureState();
    const state = {
      ...blank,
      pool: [image("img1")],
      panels: blank.panels.map((p, i) =>
        i === 0 ? { ...p, imageId: "img1", transform: DEFAULT_TRANSFORM } : p,
      ),
      annotations: [label("t1", 100, 100), label("t2", 100, 200), SYMBOL],
    };
    await openInApp(state, { saveProject });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const at = (testId: string) => {
    const { left, top, width, height } = screen.getByTestId(testId).style;
    return { left, top, width, height };
  };
  const gutter = (name: string) =>
    settingsOf("Gutter").getByLabelText<HTMLInputElement>(name);
  const toggleOuterGutter = () => fireEvent.click(gutter("Outer gutter"));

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

  // Neither takes the focus out of the field, whose visit is still open: the
  // color picker of a Mac can stay open beside the window.
  describe.each<[string, string, string, () => void, () => unknown]>([
    [
      "a run of arrow keys",
      "Color",
      "#ff0000",
      () => {
        fireEvent.keyDown(window, { key: "ArrowRight" });
        fireEvent.keyDown(window, { key: "ArrowRight" });
      },
      () => at("anno-hit-t1"),
    ],
    [
      "a drag",
      "Width",
      "24",
      () => drag("track-handle-col-0", [400, 100], [300, 100], "pointerUp"),
      () => at("panel-0-0"),
    ],
  ])("%s and an open visit", (_, name, value, act_, place) => {
    const select = () => {
      fireEvent.pointerDown(screen.getByTestId("anno-hit-t1"), { button: 0 });
      fireEvent.pointerUp(screen.getByTestId("anno-hit-t1"));
    };

    it("are a step each, whichever comes first", () => {
      select();
      const was = gutter(name).value;
      fireEvent.input(gutter(name), { target: { value } });
      const start = place();
      act_();
      expect(place()).not.toEqual(start);
      undo();
      expect(place()).toEqual(start);
      expect(gutter(name).value).toBe(value);
      undo();
      expect(gutter(name).value).toBe(was);

      act_();
      const moved = place();
      fireEvent.input(gutter(name), { target: { value } });
      undo();
      expect(gutter(name).value).toBe(was);
      expect(place()).toEqual(moved);
    });
  });

  it.each<[string, () => void, () => void, () => unknown]>([
    [
      "arrow keys",
      () => {
        fireEvent.pointerDown(screen.getByTestId("anno-hit-t1"), { button: 0 });
        fireEvent.pointerUp(screen.getByTestId("anno-hit-t1"));
      },
      () => fireEvent.keyDown(window, { key: "ArrowRight" }),
      () => at("anno-hit-t1"),
    ],
    [
      "the wheel in Frame mode",
      () => fireEvent.doubleClick(screen.getByTestId("panel-0-0")),
      () =>
        fireEvent.wheel(screen.getByTestId("panel-0-0"), {
          deltaY: -200,
          ctrlKey: true,
        }),
      () => screen.getByTestId("frame-zoom-readout").textContent,
    ],
  ])(
    "the pause that ends a run of %s leaves a visit begun since open",
    (_, begin, run, place) => {
      vi.useFakeTimers();
      begin();
      const start = place();
      run();
      const moved = place();
      expect(moved).not.toEqual(start);
      const color = gutter("Color");
      const was = color.value;
      fireEvent.input(color, { target: { value: "#ff0000" } });
      act(() => void vi.advanceTimersByTime(1000));
      fireEvent.input(color, { target: { value: "#00ff00" } });
      undo();
      expect(color.value).toBe(was);
      expect(place()).toEqual(moved);
      undo();
      expect(place()).toEqual(start);
    },
  );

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
    ["resizing", "anno-symbol-handle-br", "sizePx", [620, 470], [650, 500]],
    [
      "rotating",
      "anno-symbol-handle-rotate",
      "rotationDeg",
      [600, 400],
      [650, 450],
    ],
  ] as [string, string, "sizePx" | "rotationDeg", Point, Point][])(
    "%s a symbol is a step of its own, however the drag ends",
    async (_, handle, key, from, to) => {
      const inFile = async (): Promise<number> => {
        fireEvent.click(screen.getByTestId("save-project"));
        await settled();
        const { annotations } = saveProject.mock.lastCall![0].file.state;
        return (annotations.at(-1) as SymbolAnnotation)[key];
      };
      const start = SYMBOL[key];
      for (const end of ENDS) {
        fireEvent.pointerDown(screen.getByTestId("anno-hit-s1"), { button: 0 });
        fireEvent.pointerUp(screen.getByTestId("anno-hit-s1"));
        drag(handle, from, to, end);
        toggleOuterGutter();
        undo();
        expect(await inFile()).not.toBe(start);
        undo();
        expect(await inFile()).toBe(start);
      }
    },
  );
});
