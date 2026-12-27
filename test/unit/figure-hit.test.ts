import { describe, it, expect, vi } from "vitest";
import {
  annotationRect,
  clickAreas,
  gridHitAt,
  gutterStrips,
  imageContextAt,
  letterRects,
  menuHitsAt,
  onGutterStrip,
  type GridHit,
} from "../../src/renderer/interaction/figure-hit";
import type { MenuHits } from "../../src/renderer/interaction/intents";
import type {
  ScaleBarAnnotation,
  SymbolAnnotation,
  TextAnnotation,
} from "../../src/renderer/model/annotations";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import {
  DEFAULT_GLOBAL_STYLE,
  type Corner,
  type LetterStyle,
  type ScaleBarStyle,
} from "../../src/renderer/model/global-style";
import {
  uniformLayoutFor,
  type FreeRect,
} from "../../src/renderer/model/grid-layout";
import { DEFAULT_TRANSFORM, type Panel } from "../../src/renderer/model/panels";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import { hitFigure, label, panel } from "../helpers/figures";

/** The size of what `hitFigure` gives. */
const W = 800;
const H = 600;

/** 400 × 300 px at 1 px per µm. */
const IMAGE: ImagePoolItem = {
  id: "img",
  filename: "a.png",
  filePath: "/a.png",
  mime: "image/png",
  width: 400,
  height: 300,
  bitDepth: 8,
  calibration: { unit: "um", pixelsPerUnit: 1, source: "manual" },
};

describe("annotationRect of a scale bar", () => {
  const BAR: ScaleBarAnnotation = {
    id: "bar",
    kind: "scalebar",
    z: 1,
    panelId: "a",
    lengthValue: 50,
    lengthUnit: "um",
  };

  /** One image fills the 800 × 600 figure at twice its size: 1 µm is 2 px. */
  function barRect(opts: {
    bar?: Partial<ScaleBarAnnotation>;
    style?: Partial<ScaleBarStyle>;
    image?: ImagePoolItem;
    transform?: Panel["transform"];
  }) {
    const hit = hitFigure({
      ...initialFigureState(),
      rows: 1,
      cols: 1,
      gutterPx: 0,
      layout: uniformLayoutFor(1, 1),
      pool: [opts.image ?? IMAGE],
      panels: [
        panel("a", 0, 0, {
          imageId: "img",
          transform: opts.transform ?? DEFAULT_TRANSFORM,
        }),
      ],
      annotations: [{ ...BAR, ...opts.bar }],
      globalStyle: {
        ...DEFAULT_GLOBAL_STYLE,
        scalebar: { ...DEFAULT_GLOBAL_STYLE.scalebar, ...opts.style },
      },
    });
    const bar = hit.figure.annotations.find((a) => a.kind === "scalebar");
    if (bar?.kind !== "scalebar") throw new Error("no scale bar");
    return annotationRect(bar, hit);
  }

  it.each([
    ["br", { x: 692, y: 573.5, w: 100, h: 18.5 }],
    ["bl", { x: 8, y: 573.5, w: 100, h: 18.5 }],
    ["tr", { x: 692, y: 8, w: 100, h: 18 }],
    ["tl", { x: 8, y: 8, w: 100, h: 18 }],
  ] as [Corner, FreeRect][])(
    "covers the bar and its label in the %s corner",
    (corner, rect) => {
      expect(barRect({ bar: { cornerOverride: corner } })).toEqual(rect);
      expect(barRect({ style: { corner } })).toEqual(rect);
    },
  );

  it("is as long as the bar of a cropped, zoomed image", () => {
    const crop = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
    expect(
      barRect({ transform: { ...DEFAULT_TRANSFORM, zoom: 1.5, crop } }),
    ).toEqual({ x: 492, y: 573.5, w: 300, h: 18.5 });
  });

  it("covers a label that is wider than its bar", () => {
    expect(barRect({ bar: { lengthValue: 5 } })).toEqual({
      x: 774,
      y: 573.5,
      w: 24,
      h: 18.5,
    });
  });

  it("is at least 8 px high around a thin bar without a label", () => {
    expect(barRect({ style: { showLabel: false } })).toEqual({
      x: 692,
      y: 586,
      w: 100,
      h: 8,
    });
  });

  it("is nothing for a bar that isn't drawn", () => {
    const { calibration: _, ...uncalibrated } = IMAGE;
    expect(barRect({ image: uncalibrated })).toBeNull();
    expect(barRect({ bar: { lengthValue: 0 } })).toBeNull();
  });
});

describe("annotationRect of a text", () => {
  const TEXT: TextAnnotation = {
    id: "text",
    kind: "text",
    z: 1,
    x: 50,
    y: 60,
    text: "",
    font: "Arial",
    sizePt: 20,
    bold: false,
    italic: false,
    color: "#000000",
  };

  // A character is 0.6 × 20 wide and a line 1.2 × 20 high.
  it.each([
    ["one line", "abc", 36, 24],
    ["the widest of its lines", "ab\nabcd\nc", 48, 72],
    ["empty lines", "ab\n\n", 24, 72],
  ])("covers %s", (_, text, w, h) => {
    const hit = hitFigure(initialFigureState());
    expect(annotationRect({ ...TEXT, text }, hit)).toEqual({
      x: 50,
      y: 60,
      w,
      h,
    });
  });
});

describe("letterRects", () => {
  function firstLetter(letters: Partial<LetterStyle>, sizePt?: number) {
    const state = initialFigureState();
    const id = state.panels[0]!.id;
    return letterRects(
      hitFigure({
        ...state,
        gutterPx: 0,
        globalStyle: {
          ...DEFAULT_GLOBAL_STYLE,
          letters: { ...DEFAULT_GLOBAL_STYLE.letters, ...letters },
        },
        letterOverrides:
          sizePt === undefined ? {} : { [id]: { style: { sizePt } } },
      }),
    )[0];
  }

  // The first panel is 400 × 300 at (0, 0). One letter is 0.6 × 20 wide and
  // 1.2 × 20 high.
  it.each([
    ["tl", 10, 10],
    ["tr", 378, 10],
    ["bl", 10, 266],
    ["br", 378, 266],
  ] as [Corner, number, number][])(
    "puts a letter in the %s corner of its panel",
    (corner, x, y) => {
      const style = { corner, paddingPx: 10 };
      const rect = { x, y, w: 12, h: 24 };
      expect(firstLetter({ ...style, sizePt: 20 })).toMatchObject(rect);
      expect(firstLetter({ ...style, sizePt: 40 }, 20)).toMatchObject(rect);
    },
  );

  it("is empty when letters are hidden", () => {
    expect(firstLetter({ enabled: false })).toBeUndefined();
  });
});

/**
 * 2 × 2 with 12 px gutters, all around as well. 764 px are left for the
 * columns and 564 px for the rows, so the columns lie at 12–203 and 215–788
 * and the rows at 12–153 and 165–588.
 */
function uneven(panels: Panel[]): FigureState {
  return {
    ...initialFigureState(),
    layout: {
      kind: "uniform",
      colWeights: [0.25, 0.75],
      rowWeights: [0.25, 0.75],
    },
    panels,
  };
}

const A = panel("a", 0, 0);
const B = panel("b", 0, 1);
const C = panel("c", 1, 0);
const D = panel("d", 1, 1);
const TOP = panel("top", 0, 0, { colSpan: 2 });

describe("gridHitAt", () => {
  const at = (state: FigureState, fx: number, fy: number): GridHit | null =>
    gridHitAt(state, W, H, fx, fy);

  it("finds a gap where the row and column weights put it", () => {
    const state = uneven([A, C, D]);
    const gap = { kind: "gap", row: 0, col: 1 };
    expect(at(state, 216, 13)).toEqual(gap);
    expect(at(state, 787, 152)).toEqual(gap);
    expect(at(state, 216, 166)).toEqual({ kind: "panel", panelId: "d" });
  });

  it("finds a hidden panel, not a gap", () => {
    const state = uneven([A, { ...B, hidden: true }, C, D]);
    expect(at(state, 500, 100)).toEqual({ kind: "panel", panelId: "b" });
  });

  it("finds a merged panel across the gutter inside it", () => {
    const state = uneven([TOP, C, D]);
    expect(at(state, 209, 100)).toEqual({ kind: "panel", panelId: "top" });
  });

  it("finds nothing on a gutter, inner or outer", () => {
    const state = uneven([A, B, C, D]);
    expect(at(state, 209, 100)).toBeNull();
    expect(at(state, 100, 159)).toBeNull();
    expect(at(state, 5, 100)).toBeNull();
  });

  describe("in a free layout", () => {
    const free = (rects: Record<string, FreeRect>, panels: Panel[]) => ({
      ...uneven(panels),
      layout: { kind: "free" as const, rects },
    });

    it("finds panels by their own rects, and a gap in its equal-size cell", () => {
      const state = free({ a: { x: 0, y: 0, w: 500, h: 200 } }, [A]);
      expect(at(state, 450, 100)).toEqual({ kind: "panel", panelId: "a" });
      expect(at(state, 450, 250)).toEqual({ kind: "gap", row: 0, col: 1 });
    });

    it("takes the panel drawn on top where two overlap", () => {
      const image = { imageId: "img", transform: DEFAULT_TRANSFORM };
      const state: FigureState = {
        ...free(
          {
            a: { x: 0, y: 0, w: 400, h: 300 },
            b: { x: 200, y: 0, w: 400, h: 300 },
          },
          [A, { ...B, ...image }],
        ),
        pool: [IMAGE],
      };
      expect(at(state, 300, 100)).toEqual({ kind: "panel", panelId: "b" });
      expect(imageContextAt(300, 100, hitFigure(state))?.imageId).toBe("img");
    });
  });
});

/**
 * 3 × 3 with 12 px gutters, all around as well. The columns lie at 12–200,
 * 212–400 and 412–788, the rows at 12–288, 300–438 and 450–588.
 */
describe("gutterStrips", () => {
  const strips = (...panels: Panel[]) =>
    gutterStrips(
      {
        ...initialFigureState(),
        rows: 3,
        cols: 3,
        layout: {
          kind: "uniform",
          colWeights: [0.25, 0.25, 0.5],
          rowWeights: [0.5, 0.25, 0.25],
        },
        panels,
      },
      W,
      H,
    );
  const COLS_0_1 = {
    axis: "col",
    index: 0,
    pairSize: 376,
    pairWeight: 0.5,
    weight: 0.25,
  };
  const COLS_1_2 = {
    axis: "col",
    index: 1,
    pairSize: 564,
    pairWeight: 0.75,
    weight: 0.25,
  };
  const ROWS_0_1 = {
    axis: "row",
    index: 0,
    pairSize: 414,
    pairWeight: 0.75,
    weight: 0.5,
  };
  const ROWS_1_2 = {
    axis: "row",
    index: 1,
    pairSize: 276,
    pairWeight: 0.5,
    weight: 0.25,
  };

  it("splits a column boundary around a panel merged across it", () => {
    expect(strips(panel("wide", 1, 0, { colSpan: 2 }))).toEqual([
      { ...COLS_0_1, rect: { x: 200, y: 12, w: 12, h: 276 } },
      { ...COLS_0_1, rect: { x: 200, y: 450, w: 12, h: 138 } },
      { ...COLS_1_2, rect: { x: 400, y: 12, w: 12, h: 576 } },
      { ...ROWS_0_1, rect: { x: 12, y: 288, w: 776, h: 12 } },
      { ...ROWS_1_2, rect: { x: 12, y: 438, w: 776, h: 12 } },
    ]);
  });

  it("splits a row boundary around a panel merged across it", () => {
    expect(strips(panel("tall", 0, 1, { rowSpan: 2 }))).toEqual([
      { ...COLS_0_1, rect: { x: 200, y: 12, w: 12, h: 576 } },
      { ...COLS_1_2, rect: { x: 400, y: 12, w: 12, h: 576 } },
      { ...ROWS_0_1, rect: { x: 12, y: 288, w: 188, h: 12 } },
      { ...ROWS_0_1, rect: { x: 412, y: 288, w: 376, h: 12 } },
      { ...ROWS_1_2, rect: { x: 12, y: 438, w: 776, h: 12 } },
    ]);
  });
});

describe("onGutterStrip", () => {
  const on = (state: FigureState, fx: number, fy: number): boolean =>
    onGutterStrip(state, W, H, fx, fy);

  it("covers 6 px to each side of a boundary between columns or rows", () => {
    const state = uneven([A, B, C, D]);
    expect([202, 204, 214, 216].map((fx) => on(state, fx, 80))).toEqual([
      false,
      true,
      true,
      false,
    ]);
    expect([152, 154, 164, 166].map((fy) => on(state, 100, fy))).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });

  it("isn't inside a panel that spans the boundary", () => {
    const state = uneven([TOP, C, D]);
    expect(on(state, 209, 80)).toBe(false);
    expect(on(state, 209, 159)).toBe(true);
    expect(on(state, 209, 400)).toBe(true);
  });

  it("isn't outside the rows and columns, or in a free layout", () => {
    const state = uneven([A, B, C, D]);
    expect(on(state, 209, 5)).toBe(false);
    expect(on(state, 209, 700)).toBe(false);
    const free: FigureState = { ...state, layout: { kind: "free", rects: {} } };
    expect(on(free, 209, 80)).toBe(false);
    expect(on(free, 400, 80)).toBe(false);
  });
});

describe("clickAreas", () => {
  const STATE: FigureState = {
    ...initialFigureState(),
    gutterPx: 0,
    annotations: [
      {
        id: "text",
        kind: "text",
        z: 5,
        x: 50,
        y: 60,
        text: "abc",
        font: "Arial",
        sizePt: 20,
        bold: false,
        italic: false,
        color: "#000000",
      },
      {
        id: "symbol",
        kind: "symbol",
        z: 1,
        symbolId: "shape-square",
        x: 100,
        y: 100,
        sizePx: 20,
        rotationDeg: 0,
        color: "#000000",
        strokeWidthPx: 2,
        fillMode: "outlined",
        strokeStyle: "solid",
      },
    ],
  };
  const hit = hitFigure(STATE);

  it("lists the annotations in the order they are painted", () => {
    const { annotations } = clickAreas(hit, 1);
    expect(annotations.map((a) => a.annotation.id)).toEqual(["symbol", "text"]);
  });

  it("is what is drawn from 100% on", () => {
    for (const figurePxPerCssPx of [1, 0.25]) {
      const { annotations, letters } = clickAreas(hit, figurePxPerCssPx);
      expect(annotations.map((a) => a.rect)).toEqual(
        annotations.map((a) => annotationRect(a.annotation, hit)),
      );
      expect(letters).toEqual(letterRects(hit));
    }
  });

  it("grows to 8 px of the screen and keeps the top left corner", () => {
    const { annotations, letters } = clickAreas(hit, 4);
    expect(annotations.map((a) => a.rect)).toEqual([
      { x: 90, y: 90, w: 32, h: 32 },
      { x: 50, y: 60, w: 36, h: 32 },
    ]);
    const [drawn] = letterRects(hit);
    expect(letters[0]).toEqual({ ...drawn, w: 32, h: 32 });
  });
});

describe("menuHitsAt", () => {
  const symbol = (id: string, z: number, x: number): SymbolAnnotation => ({
    id,
    kind: "symbol",
    z,
    symbolId: "shape-square",
    x,
    y: 200,
    sizePx: 40,
    rotationDeg: 0,
    color: "#000000",
    strokeWidthPx: 2,
    fillMode: "outlined",
    strokeStyle: "solid",
  });

  /**
   * An image, an empty and a hidden panel, and a gap, with 12 px gutters and
   * margins: columns 12–394 and 406–788, rows 12–294 and 306–588.
   */
  const STATE: FigureState = {
    ...initialFigureState(),
    rows: 2,
    cols: 2,
    gutterPx: 12,
    outerGutter: true,
    layout: uniformLayoutFor(2, 2),
    pool: [IMAGE],
    panels: [
      panel("image", 0, 0, { imageId: "img", transform: DEFAULT_TRANSFORM }),
      panel("empty", 0, 1),
      panel("hidden", 1, 0, { hidden: true }),
    ],
    annotations: [
      symbol("top", 5, 200),
      symbol("low", 1, 200),
      symbol("later", 1, 230),
    ],
  };
  const at = (fx: number, fy: number, figurePxPerCssPx = 1) =>
    menuHitsAt(STATE, hitFigure(STATE), fx, fy, figurePxPerCssPx);

  it.each<[string, number, number, Partial<MenuHits>]>([
    ["an image", 100, 250, { panel: { id: "image", kind: "image" } }],
    [
      "an empty panel",
      600,
      150,
      { panel: { id: "empty", kind: "empty-panel" } },
    ],
    [
      "a hidden panel",
      200,
      450,
      { panel: { id: "hidden", kind: "hidden-panel" } },
    ],
    ["a gap", 600, 450, { gap: { row: 1, col: 1 } }],
    ["the strip between the columns", 400, 150, { gutterStrip: true }],
    ["the outer margin", 5, 5, {}],
    ["beside the figure", -5, 100, { inFigure: false }],
  ])("%s", (_, fx, fy, expected) => {
    expect(at(fx, fy)).toEqual({
      annotation: null,
      letterPanelId: null,
      gutterStrip: false,
      panel: null,
      gap: null,
      inFigure: true,
      ...expected,
    });
  });

  it("takes the annotation painted on top: the highest z, then the last", () => {
    expect(at(190, 200).annotation).toEqual({ id: "top", kind: "symbol" });
    expect(at(215, 200).annotation?.id).toBe("top");
    expect(at(245, 200).annotation?.id).toBe("later");
    const equal = {
      ...STATE,
      annotations: STATE.annotations.map((a) => ({ ...a, z: 1 })),
    };
    expect(
      menuHitsAt(equal, hitFigure(equal), 190, 200, 1).annotation?.id,
    ).toBe("low");
  });

  it("reports a letter together with the panel below it", () => {
    const [letter] = letterRects(hitFigure(STATE));
    const hits = at(letter!.x + 2, letter!.y + 2);
    expect(hits.letterPanelId).toBe("image");
    expect(hits.panel?.id).toBe("image");
  });

  // The symbols are 40 px large and lie at 180–220 and 210–250; one is grown
  // to 80 px at 10 figure px per CSS px.
  it("finds a small object in 8 px of the screen, to its right and below", () => {
    expect(at(251, 200).annotation).toBeNull();
    expect(at(251, 200, 10).annotation?.id).toBe("top");
    expect(at(289, 259, 10).annotation?.id).toBe("later");
    expect(at(291, 200, 10).annotation).toBeNull();
    expect(at(179, 200, 10).annotation).toBeNull();
    expect(at(251, 200, 0.1).annotation).toBeNull();
  });
});

describe("the size of words", () => {
  /** Measures in the drawn font: bold letters are twice as wide. */
  class WideWhenBold {
    font = "";
    getContext() {
      return this;
    }
    measureText = (text: string) => ({
      width: text.length * (this.font.includes("bold") ? 20 : 10),
    });
  }

  it("is measured, for labels and letters alike", async () => {
    vi.stubGlobal("OffscreenCanvas", WideWhenBold);
    vi.resetModules();
    const measured = await import("../../src/renderer/interaction/figure-hit");
    const blank = initialFigureState();
    const { letters } = blank.globalStyle;
    const hit = hitFigure({
      ...blank,
      annotations: [label("t", 100, 100), { ...label("b", 0, 0), bold: true }],
      globalStyle: {
        ...blank.globalStyle,
        letters: { ...letters, enabled: true, bold: true },
      },
    });
    const { annotations, letters: shown } = measured.clickAreas(hit, 1);
    expect(annotations.map(({ rect }) => rect.w)).toEqual([50, 100]);
    expect(shown[0]!.w).toBe(20);
    vi.unstubAllGlobals();
    vi.resetModules();
  });
});
