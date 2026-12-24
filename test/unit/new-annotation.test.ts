import { describe, it, expect } from "vitest";
import {
  duplicateAnnotations,
  movePatch,
  newScaleBar,
  newSymbol,
  newText,
} from "../../src/renderer/components/Annotations/new-annotation";
import type { HitFigure } from "../../src/renderer/interaction/figure-hit";
import type {
  Annotation,
  TextAnnotation,
} from "../../src/renderer/model/annotations";
import { initialDefaultScalebarStyle } from "../../src/renderer/model/default-scalebar-style";
import { initialDefaultSymbolStyle } from "../../src/renderer/model/default-symbol-style";
import { initialDefaultTextStyle } from "../../src/renderer/model/default-text-style";
import {
  addAnnotations,
  figureReducer,
  rotatePanel90,
  updateAnnotation,
} from "../../src/renderer/model/figure-actions";
import { deriveFigure } from "../../src/renderer/model/figure-derivations";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { uniformLayoutFor } from "../../src/renderer/model/grid-layout";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import { computePanelRects } from "../../src/renderer/render/coords";

/**
 * Two 400 × 600 panels side by side, the right one empty. The 400 × 300 image
 * lies in the left one at its own size, from y = 150 to 450.
 */
const STATE: FigureState = {
  ...initialFigureState(),
  rows: 1,
  cols: 2,
  gutterPx: 0,
  outerGutter: false,
  layout: uniformLayoutFor(1, 2),
  pool: [
    {
      id: "img",
      filename: "a.png",
      filePath: "/a.png",
      mime: "image/png",
      width: 400,
      height: 300,
      bitDepth: 8,
    },
  ],
  panels: [
    {
      id: "left",
      row: 0,
      col: 0,
      rowSpan: 1,
      colSpan: 1,
      imageId: "img",
      transform: DEFAULT_TRANSFORM,
    },
    { id: "right", row: 0, col: 1, rowSpan: 1, colSpan: 1 },
  ],
};

function hitFigure(state: FigureState): HitFigure {
  const figure = deriveFigure(state, {
    canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
  });
  const rects = computePanelRects(figure);
  return {
    figure,
    panelRectsById: new Map(
      figure.panels.map((p, i) => [p.panelId!, rects[i]!]),
    ),
    imagesById: new Map(state.pool.map((image) => [image.id, image])),
  };
}
const HIT = hitFigure(STATE);

const TEXT_STYLE = initialDefaultTextStyle();
const SYMBOL_STYLE = initialDefaultSymbolStyle();

function textAt(x: number, y: number): TextAnnotation {
  return newText(x, y, "a", TEXT_STYLE, HIT);
}

function points(annotations: readonly Annotation[]): number[][] {
  return annotations.map((a) => (a.kind === "scalebar" ? [] : [a.x, a.y]));
}

describe("new annotations", () => {
  it("binds a text and a symbol to the image below, in the tool's style", () => {
    const bound = {
      x: 100,
      y: 300,
      imageId: "img",
      panelId: "left",
      anchor: { imgU: 0.25, imgV: 0.5 },
    };
    const text = newText(100, 300, "Cell", TEXT_STYLE, HIT);
    expect(text).toMatchObject({ ...TEXT_STYLE, ...bound, text: "Cell", z: 5 });
    expect(newSymbol(100, 300, SYMBOL_STYLE, HIT)).toMatchObject({
      ...SYMBOL_STYLE,
      ...bound,
      sizePx: 60,
      rotationDeg: 0,
      z: 1,
    });
  });

  it("binds nothing on an empty panel or beside the image", () => {
    expect(textAt(500, 300)).not.toHaveProperty("imageId");
    expect(textAt(100, 100)).not.toHaveProperty("panelId");
    expect(newSymbol(500, 300, SYMBOL_STYLE, HIT)).not.toHaveProperty("anchor");
  });

  it("gives a scale bar the last used length and corner", () => {
    const style = {
      ...initialDefaultScalebarStyle(),
      lengthValue: 20,
      cornerOverride: "tl" as const,
    };
    expect(newScaleBar("left", "img", style)).toMatchObject({
      panelId: "left",
      imageId: "img",
      lengthValue: 20,
      lengthUnit: "um",
      cornerOverride: "tl",
      z: 10,
    });
  });
});

describe("movePatch", () => {
  const TWO_IMAGES: FigureState = {
    ...STATE,
    pool: [...STATE.pool, { ...STATE.pool[0]!, id: "other" }],
    panels: [
      STATE.panels[0]!,
      { ...STATE.panels[0]!, id: "right", col: 1, imageId: "other" },
    ],
  };

  function moved(a: TextAnnotation, dx: number, state = STATE): Annotation {
    const patch = movePatch(a, dx, 0, hitFigure(state))!;
    const s = [addAnnotations([a]), updateAnnotation(a.id, patch)].reduce(
      figureReducer,
      state,
    );
    return s.annotations[0]!;
  }

  it("anchors a label again where it lands on its image", () => {
    expect(movePatch(textAt(100, 300), 100, 75, HIT)).toEqual({
      x: 200,
      y: 375,
      imageId: "img",
      panelId: "left",
      anchor: { imgU: 0.5, imgV: 0.75 },
    });
  });

  it("frees a label that leaves its image", () => {
    const free = moved(textAt(100, 300), 400);
    expect(free).toMatchObject({ x: 500, y: 300 });
    for (const key of ["imageId", "panelId", "anchor"]) {
      expect(free).not.toHaveProperty(key);
    }
  });

  it("binds a label to the image it is dropped on", () => {
    const onOther = {
      x: 500,
      y: 300,
      imageId: "other",
      panelId: "right",
      anchor: { imgU: 0.25, imgV: 0.5 },
    };
    expect(moved(textAt(100, 300), 400, TWO_IMAGES)).toMatchObject(onOther);
    const free = { ...textAt(790, 5), y: 300, x: 900 };
    expect(moved(free, -400, TWO_IMAGES)).toMatchObject(onOther);
  });

  it("never moves a scale bar", () => {
    const bar = newScaleBar("left", "img", initialDefaultScalebarStyle());
    expect(
      movePatch({ ...bar, resolvedPanelId: "left" }, 10, 10, HIT),
    ).toBeNull();
  });
});

describe("duplicateAnnotations", () => {
  it("copies text and symbols 12 px down and right, still bound", () => {
    const text = textAt(100, 300);
    const symbol = newSymbol(500, 300, SYMBOL_STYLE, HIT);
    const bar = newScaleBar("left", "img", initialDefaultScalebarStyle());
    const copies = duplicateAnnotations([text, bar, symbol], HIT);

    expect(copies).toEqual([
      {
        ...text,
        id: copies[0]!.id,
        x: 112,
        y: 312,
        anchor: { imgU: 0.28, imgV: 0.54 },
      },
      { ...symbol, id: copies[1]!.id, x: 512, y: 312 },
    ]);
    expect(new Set([text, symbol, ...copies].map((a) => a.id)).size).toBe(4);
  });

  it("stays on the image and in the figure at their edges", () => {
    expect(points(duplicateAnnotations([textAt(395, 300)], HIT))).toEqual([
      [383, 312],
    ]);
    expect(points(duplicateAnnotations([textAt(795, 595)], HIT))).toEqual([
      [783, 583],
    ]);
  });

  it("keeps the distances between several, unless they'd have to part", () => {
    const together = [textAt(300, 300), textAt(395, 300)];
    expect(points(duplicateAnnotations(together, HIT))).toEqual([
      [288, 312],
      [383, 312],
    ]);
    const apart = [textAt(5, 5), textAt(795, 595)];
    expect(points(duplicateAnnotations(apart, HIT))).toEqual([
      [17, 17],
      [783, 583],
    ]);
  });

  it("never lets a copy fall onto its original when the image turns", () => {
    const onImage = textAt(100, 300);
    const draggedOff = { ...textAt(100, 300), id: "off", x: 500 };
    const originals = [onImage, draggedOff];
    const copies = duplicateAnnotations(originals, HIT);
    const state = [
      addAnnotations([...originals, ...copies]),
      rotatePanel90("left"),
    ].reduce(figureReducer, STATE);

    const [a, , copyOfA, copyOfB] = points(state.annotations);
    expect(copyOfA).not.toEqual(a);
    expect(copyOfB).toEqual([512, 312]);
  });
});
