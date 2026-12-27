import { describe, it, expect } from "vitest";
import {
  duplicateAnnotations,
  movePatch,
  newScaleBar,
  newSymbol,
  newText,
} from "../../src/renderer/components/Annotations/new-annotation";
import type {
  Annotation,
  ScaleBarAnnotation,
  TextAnnotation,
} from "../../src/renderer/model/annotations";
import {
  initialDefaultScalebarStyle,
  type DefaultScalebarStyle,
} from "../../src/renderer/model/default-scalebar-style";
import { initialDefaultSymbolStyle } from "../../src/renderer/model/default-symbol-style";
import { initialDefaultTextStyle } from "../../src/renderer/model/default-text-style";
import {
  addAnnotations,
  figureReducer,
  rotatePanel90,
  updateAnnotation,
} from "../../src/renderer/model/figure-actions";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { uniformLayoutFor } from "../../src/renderer/model/grid-layout";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import { textSize } from "../../src/renderer/model/text-size";
import { hitFigure } from "../helpers/figures";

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

const HIT = hitFigure(STATE);

const BAR: ScaleBarAnnotation = {
  id: "bar",
  kind: "scalebar",
  z: 10,
  panelId: "left",
  imageId: "img",
  lengthValue: 100,
  lengthUnit: "um",
  cornerOverride: "br",
};

const TEXT_STYLE = initialDefaultTextStyle();
const SYMBOL_STYLE = initialDefaultSymbolStyle();

function textAt(x: number, y: number): TextAnnotation {
  return newText(x, y, "a", TEXT_STYLE, HIT);
}

/** Of a text of one letter that starts at (x, y): the point it is tied by. */
function anchorAt(x: number, y: number): { imgU: number; imgV: number } {
  const { w, h } = textSize(textAt(x, y));
  return {
    imgU: expect.closeTo((x + w / 2) / 400, 9) as number,
    imgV: expect.closeTo((y + h / 2 - 150) / 300, 9) as number,
  };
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
    // Tied by its middle, not by the corner it is placed with.
    const { w, h } = textSize({ ...TEXT_STYLE, text: "Cell" });
    const text = newText(100 - w / 2, 300 - h / 2, "Cell", TEXT_STYLE, HIT);
    expect(text).toMatchObject({
      ...TEXT_STYLE,
      ...bound,
      x: 100 - w / 2,
      y: 300 - h / 2,
      text: "Cell",
      z: 5,
    });
    expect(newSymbol(100, 300, SYMBOL_STYLE, HIT)).toMatchObject({
      ...SYMBOL_STYLE,
      ...bound,
      sizePx: 60,
      rotationDeg: 0,
      z: 1,
    });
  });

  it("binds to the panel on an empty one and beside the image", () => {
    expect(textAt(500, 300)).toMatchObject({ panelId: "right" });
    expect(textAt(500, 300)).not.toHaveProperty("imageId");
    expect(textAt(100, 100)).toMatchObject({ panelId: "left" });
    expect(textAt(100, 100)).not.toHaveProperty("imageId");
    const symbol = newSymbol(500, 300, SYMBOL_STYLE, HIT);
    expect(symbol).toMatchObject({ panelId: "right" });
    expect(symbol).not.toHaveProperty("anchor");
  });

  it("binds nothing outside the panels", () => {
    const margin = hitFigure({ ...STATE, gutterPx: 40, outerGutter: true });
    const symbol = newSymbol(5, 5, SYMBOL_STYLE, margin);
    expect(symbol).not.toHaveProperty("panelId");
    expect(symbol).not.toHaveProperty("imageId");
  });

  describe("a scale bar", () => {
    const AUTO = initialDefaultScalebarStyle();
    // 400 px wide, so 200 µm of which a third is 67.
    const SCALED: FigureState = {
      ...STATE,
      pool: [
        {
          ...STATE.pool[0]!,
          calibration: { unit: "um", pixelsPerUnit: 2, source: "manual" },
        },
      ],
    };
    const bar = (
      style: Partial<DefaultScalebarStyle>,
      state: FigureState = SCALED,
    ) => newScaleBar("left", { ...AUTO, ...style }, hitFigure(state))!;

    it("gets a round length that fits, and the figure's corner", () => {
      expect(bar({})).toMatchObject({
        kind: "scalebar",
        panelId: "left",
        imageId: "img",
        lengthValue: 50,
        lengthUnit: "um",
        cornerOverride: "br",
        z: 10,
      });
      const { globalStyle } = SCALED;
      const scalebar = { ...globalStyle.scalebar, corner: "tr" as const };
      const state = { ...SCALED, globalStyle: { ...globalStyle, scalebar } };
      expect(bar({}, state).cornerOverride).toBe("tr");
    });

    it("gets the chosen length and corner, but no length that is too long", () => {
      expect(bar({ lengthValue: 150, cornerOverride: "tl" })).toMatchObject({
        lengthValue: 150,
        cornerOverride: "tl",
      });
      expect(bar({ lengthValue: 201 }).lengthValue).toBe(50);
    });

    it("takes a corner that no other bar has, the letter's last", () => {
      let state = SCALED;
      const corners = [];
      for (let i = 0; i < 5; i++) {
        const next = bar({}, state);
        corners.push(next.cornerOverride);
        state = figureReducer(state, addAnnotations([next]));
      }
      // With all four taken, it is the first one again.
      expect(corners).toEqual(["br", "bl", "tr", "tl", "br"]);
    });

    it("is none on an empty panel or an image without a scale", () => {
      expect(newScaleBar("right", AUTO, HIT)).toBeNull();
      expect(newScaleBar("left", AUTO, HIT)).toBeNull();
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
      (prev, action) => figureReducer(prev, action),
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
      anchor: anchorAt(200, 375),
    });
  });

  it("frees a label that leaves its image", () => {
    const beside = moved(textAt(100, 300), 400);
    expect(beside).toMatchObject({ x: 500, y: 300, panelId: "right" });
    expect(beside).not.toHaveProperty("imageId");
    expect(beside).not.toHaveProperty("anchor");
    const outside = moved(textAt(100, 300), 900);
    expect(outside).not.toHaveProperty("panelId");
  });

  it("binds a label to the image it is dropped on", () => {
    const onOther = {
      x: 500,
      y: 300,
      imageId: "other",
      panelId: "right",
      anchor: anchorAt(100, 300),
    };
    expect(moved(textAt(100, 300), 400, TWO_IMAGES)).toMatchObject(onOther);
    const free = textAt(900, 300);
    expect(moved(free, -400, TWO_IMAGES)).toMatchObject(onOther);
  });

  it("never moves a scale bar", () => {
    expect(
      movePatch({ ...BAR, resolvedPanelId: "left" }, 10, 10, HIT),
    ).toBeNull();
  });
});

describe("duplicateAnnotations", () => {
  it("copies text and symbols 12 px down and right, still bound", () => {
    const text = textAt(100, 300);
    const symbol = newSymbol(500, 300, SYMBOL_STYLE, HIT);
    const copies = duplicateAnnotations([text, BAR, symbol], HIT);

    expect(copies).toEqual([
      {
        ...text,
        id: copies[0]!.id,
        x: 112,
        y: 312,
        anchor: anchorAt(112, 312),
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
    ].reduce((s, a) => figureReducer(s, a), STATE);

    const [a, , copyOfA, copyOfB] = points(state.annotations);
    expect(copyOfA).not.toEqual(a);
    expect(copyOfB).toEqual([512, 312]);
  });
});
