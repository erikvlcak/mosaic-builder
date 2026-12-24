import { describe, expect, it } from "vitest";
import {
  newScaleBar,
  newSymbol,
  newText,
} from "../../src/renderer/components/Annotations/new-annotation";
import type { HitFigure } from "../../src/renderer/interaction/figure-hit";
import type {
  SymbolAnnotation,
  TextAnnotation,
} from "../../src/renderer/model/annotations";
import { initialDefaultScalebarStyle } from "../../src/renderer/model/default-scalebar-style";
import { initialDefaultSymbolStyle } from "../../src/renderer/model/default-symbol-style";
import { initialDefaultTextStyle } from "../../src/renderer/model/default-text-style";
import {
  addAnnotations,
  addToPool,
  flipPanelH,
  flipPanelV,
  mergeCells,
  placeIntoPanel,
  relinkPoolImage,
  resetPanelCrop,
  resetPanelTransform,
  resetToState,
  resetToUniformGridAction,
  resizeGrid,
  resizePanelFreeformAction,
  restorePanelAt,
  rotatePanel90,
  setGutterPx,
  setOuterGutter,
  setPanelCrop,
  setPanelFit,
  setPanelTransform,
  setTrackWeightAction,
  swapPanels,
  unmergePanelAction,
  type FigureAction,
} from "../../src/renderer/model/figure-actions";
import { deriveFigure } from "../../src/renderer/model/figure-derivations";
import {
  figureReducer,
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import { computePanelRects } from "../../src/renderer/render/coords";
import {
  drawFigure,
  type DrawCtx,
} from "../../src/renderer/render/draw-figure";

const CANVAS = { widthPx: 800, heightPx: 600, background: "#FFFFFF" };
const IMG: ImagePoolItem = {
  id: "img",
  filename: "a.png",
  filePath: "/x/a.png",
  mime: "image/png",
  width: 400,
  height: 200,
  bitDepth: 8,
};
const OTHER: ImagePoolItem = { ...IMG, id: "other", width: 200 };

type Point = [number, number];
/** a, b, c, d, e, f, as in `ctx.transform`. */
type Matrix = [number, number, number, number, number, number];

function times(m: Matrix, n: Matrix): Matrix {
  const [a, b, c, d, e, f] = m;
  const [a2, b2, c2, d2, e2, f2] = n;
  return [
    a * a2 + c * b2,
    b * a2 + d * b2,
    a * c2 + c * d2,
    b * c2 + d * d2,
    a * e2 + c * f2 + e,
    b * e2 + d * f2 + f,
  ];
}

/**
 * Where `drawFigure` puts the point (u, v) of the image: from the canvas calls
 * themselves, so a mistake in our own projection can't hide.
 */
function drawnAt(state: FigureState, u: number, v: number): Point {
  let m: Matrix = [1, 0, 0, 1, 0, 0];
  const stack: Matrix[] = [];
  const points: Point[] = [];
  const bitmap = state.pool.find((p) => p.id === IMG.id)!;
  const calls: Partial<DrawCtx> = {
    save: () => void stack.push(m),
    restore: () => void (m = stack.pop()!),
    translate: (x, y) => void (m = times(m, [1, 0, 0, 1, x, y])),
    scale: (x, y) => void (m = times(m, [x, 0, 0, y, 0, 0])),
    rotate: (r) =>
      void (m = times(m, [
        Math.cos(r),
        Math.sin(r),
        -Math.sin(r),
        Math.cos(r),
        0,
        0,
      ])),
    measureText: () => ({ width: 0 }),
    drawImage: (_img: unknown, ...n: number[]) => {
      const [sx, sy, sw, sh, dx, dy, dw, dh] = n as [
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
      ];
      const x = dx + ((u * bitmap.width - sx) / sw) * dw;
      const y = dy + ((v * bitmap.height - sy) / sh) * dh;
      points.push([m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
    },
  };
  const ctx = new Proxy(calls, {
    get: (t, k) => (k in t ? t[k as keyof DrawCtx] : () => undefined),
    set: () => true,
  }) as DrawCtx;
  drawFigure(
    ctx,
    deriveFigure({ ...state, annotations: [] }, { canvas: CANVAS }),
    new Map([[IMG.id, bitmap as unknown as ImageBitmap]]),
  );
  expect(points).toHaveLength(1);
  return points[0]!;
}

function run(state: FigureState, ...actions: FigureAction[]): FigureState {
  return actions.reduce(figureReducer, state);
}

function hitFigure(state: FigureState): HitFigure {
  const figure = deriveFigure(state, { canvas: CANVAS });
  const rects = computePanelRects(figure);
  return {
    figure,
    panelRectsById: new Map(
      figure.panels.map((p, i) => [p.panelId!, rects[i]!]),
    ),
    imagesById: new Map(state.pool.map((p) => [p.id, p])),
  };
}

const SPOTS: Point[] = [
  [0.4, 0.45],
  [0.55, 0.6],
];

/** A label and a symbol placed where the image shows the two spots. */
function withLabels(state: FigureState): FigureState {
  const [label, symbol] = SPOTS.map(([u, v]) => drawnAt(state, u, v));
  const hit = hitFigure(state);
  return run(
    state,
    addAnnotations([
      newText(...label!, "cell", initialDefaultTextStyle(), hit),
      newSymbol(...symbol!, initialDefaultSymbolStyle(), hit),
    ]),
  );
}

function expectOnTheirSpots(state: FigureState): void {
  const annos = state.annotations as (TextAnnotation | SymbolAnnotation)[];
  expect(annos).toHaveLength(2);
  const host = state.panels.find((p) => p.imageId === IMG.id)!;
  annos.forEach((a, i) => {
    const [x, y] = drawnAt(state, ...SPOTS[i]!);
    expect(a.x).toBeCloseTo(x, 6);
    expect(a.y).toBeCloseTo(y, 6);
    expect(a.panelId).toBe(host.id);
  });
}

function placed(): { state: FigureState; panelId: string; ids: string[] } {
  const empty = initialFigureState();
  const ids = empty.panels.map((p) => p.id);
  const state = run(empty, addToPool(IMG), placeIntoPanel("img", ids[0]!));
  return { state, panelId: ids[0]!, ids };
}

const UNEVEN = [
  setTrackWeightAction("col", 0, 0.7),
  setTrackWeightAction("row", 0, 0.35),
];

describe("labels follow their image", () => {
  const CASES: [string, (id: string, ids: string[]) => FigureAction[]][] = [
    ["rotated", (id) => [rotatePanel90(id)]],
    ["rotated and reset", (id) => [rotatePanel90(id), resetPanelTransform(id)]],
    ["flipped", (id) => [flipPanelH(id), flipPanelV(id)]],
    ["Fill", (id) => [setPanelFit(id, "cover")]],
    ["Stretch", (id) => [setPanelFit(id, "stretch")]],
    [
      "Stretch, rotated",
      (id) => [setPanelFit(id, "stretch"), rotatePanel90(id)],
    ],
    [
      "panned and zoomed",
      (id) => [
        setPanelTransform(id, {
          ...DEFAULT_TRANSFORM,
          zoom: 1.7,
          panX: 20,
          panY: -9,
        }),
      ],
    ],
    ["cropped", (id) => [setPanelCrop(id, { x: 0.3, y: 0.2, w: 0.5, h: 0.6 })]],
    [
      "cropped and back",
      (id) => [
        setPanelCrop(id, { x: 0.3, y: 0.2, w: 0.5, h: 0.6 }),
        resetPanelCrop(id),
      ],
    ],
    ["gutter width", () => [setGutterPx(37)]],
    ["outer gutter", () => [setOuterGutter(false)]],
    ["dragged gutters", () => UNEVEN],
    ["made equal", () => [...UNEVEN, resetToUniformGridAction()]],
    [
      "corner handle",
      (id) => [resizePanelFreeformAction(id, "br", 40, 30, CANVAS)],
    ],
    ["more rows and columns", () => [resizeGrid(3, 4)]],
    ["swapped", (id, ids) => [...UNEVEN, swapPanels(id, ids[3]!)]],
    [
      "relinked to another size",
      () => [
        relinkPoolImage("img", {
          filePath: "/x/b.png",
          filename: "b.png",
          mime: "image/png",
          width: 300,
          height: 500,
          bitDepth: 16,
        }),
      ],
    ],
  ];

  it.each(CASES)("%s", (_name, actions) => {
    const { state, panelId, ids } = placed();
    expectOnTheirSpots(run(withLabels(state), ...actions(panelId, ids)));
  });

  it.each(CASES)("%s, in uneven rows and columns", (_name, actions) => {
    const { state, panelId, ids } = placed();
    const uneven = run(state, ...UNEVEN);
    expectOnTheirSpots(run(withLabels(uneven), ...actions(panelId, ids)));
  });

  it("in an old free layout, and out of it", () => {
    const { state, panelId, ids } = placed();
    const free: FigureState = {
      ...state,
      panels: state.panels.slice(0, 3),
      layout: {
        kind: "free",
        rects: {
          [ids[0]!]: { x: 8, y: 8, w: 250, h: 200 },
          [ids[1]!]: { x: 266, y: 8, w: 526, h: 200 },
          [ids[2]!]: { x: 8, y: 216, w: 250, h: 376 },
        },
      },
    };
    const rotated = run(withLabels(free), rotatePanel90(panelId));
    expectOnTheirSpots(rotated);
    expectOnTheirSpots(run(rotated, resetToUniformGridAction()));
    expectOnTheirSpots(run(rotated, restorePanelAt(1, 1)));
  });

  it("through a merge and an unmerge", () => {
    const { state } = placed();
    const merged = run(
      withLabels(state),
      mergeCells([
        { row: 0, col: 0 },
        { row: 0, col: 1 },
      ]),
    );
    expectOnTheirSpots(merged);
    const host = merged.panels.find((p) => p.imageId === IMG.id)!;
    expectOnTheirSpots(run(merged, unmergePanelAction(host.id)));
    // Splits the merged panel, because it no longer fits.
    expectOnTheirSpots(run(merged, resizeGrid(2, 1)));
  });

  it("and so does a scale bar that a merge keeps", () => {
    const { state, panelId } = placed();
    const calibrated: ImagePoolItem = {
      ...IMG,
      calibration: { pixelsPerUnit: 2, unit: "um", source: "manual" },
    };
    const bar = newScaleBar(panelId, "img", initialDefaultScalebarStyle());
    const { imageId: _old, ...unbound } = bar;
    const s = run(
      { ...state, pool: [calibrated] },
      addAnnotations([bar, { ...unbound, id: "from-an-old-file" }]),
      mergeCells([
        { row: 0, col: 0 },
        { row: 1, col: 0 },
      ]),
    );
    const host = s.panels.find((p) => p.imageId === IMG.id)!;
    expect(s.annotations.map((a) => a.panelId)).toEqual([host.id, host.id]);
  });

  it("goes with an image that a merge takes out of the figure", () => {
    const { state, ids } = placed();
    const s = run(
      withLabels(state),
      swapPanels(ids[0]!, ids[1]!),
      addToPool(OTHER),
      placeIntoPanel("other", ids[0]!),
      mergeCells([
        { row: 0, col: 0 },
        { row: 0, col: 1 },
      ]),
    );
    expect(s.annotations).toEqual([]);
  });
});

describe("labels stay where they are", () => {
  it("when another image is drawn differently, or a project is opened", () => {
    const { state, ids } = placed();
    const labelled = run(
      withLabels(state),
      addToPool(OTHER),
      placeIntoPanel("other", ids[1]!),
    );
    // As in a file saved before labels followed every change.
    const off: FigureState = {
      ...labelled,
      annotations: (labelled.annotations as TextAnnotation[]).map((a) => ({
        ...a,
        x: a.x - 15,
      })),
    };
    expect(run(state, resetToState(off))).toBe(off);
    expect(run(off, rotatePanel90(ids[1]!)).annotations).toBe(off.annotations);
    expectOnTheirSpots(run(off, rotatePanel90(ids[0]!)));
  });

  // Files from before keep such a label bound to the image it was dragged off.
  it.each<[string, Point]>([
    ["onto another panel", [600, 450]],
    ["into the margin", [5, 6]],
    ["beside the image in its own panel", [200, 20]],
  ])("in an old file, once dragged %s", (_name, [x, y]) => {
    const { state, panelId } = placed();
    const labelled = withLabels(state);
    const old: FigureState = {
      ...labelled,
      annotations: labelled.annotations.map((a) => ({ ...a, x, y })),
    };
    const s = run(old, setGutterPx(13), rotatePanel90(panelId));
    expect(s.annotations).toMatchObject([
      { x, y },
      { x, y },
    ]);
    expect(s.annotations[0]).not.toHaveProperty("imageId");
  });

  it("but not a label whose part of the image is out of sight", () => {
    const { state, panelId } = placed();
    const s = run(
      withLabels(state),
      setPanelTransform(panelId, { ...DEFAULT_TRANSFORM, zoom: 6, panX: 900 }),
    );
    expect((s.annotations[0] as TextAnnotation).x).toBeGreaterThan(400);
    expectOnTheirSpots(run(s, resetPanelTransform(panelId)));
  });

  it("on a stretched image, whose old files have another anchor", () => {
    const { state, panelId } = placed();
    const stretched = withLabels(run(state, setPanelFit(panelId, "stretch")));
    const old: FigureState = {
      ...stretched,
      annotations: (stretched.annotations as TextAnnotation[]).map((a) => ({
        ...a,
        anchor: { imgU: a.anchor!.imgU, imgV: a.anchor!.imgV + 0.05 },
      })),
    };
    expectOnTheirSpots(run(old, setGutterPx(20)));
    expectOnTheirSpots(run(old, rotatePanel90(panelId), setGutterPx(20)));
  });
});
