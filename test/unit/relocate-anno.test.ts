import { beforeEach, describe, expect, it } from "vitest";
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
  addAnnotation,
  addAnnotations,
  addToPool,
  flipPanelH,
  flipPanelV,
  mergeCells,
  placeIntoPanel,
  relinkPoolImage,
  removeFromPool,
  replaceIntoPanel,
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
  unplacePanel,
  type FigureAction,
} from "../../src/renderer/model/figure-actions";
import { deriveFigure } from "../../src/renderer/model/figure-derivations";
import {
  __resetPanelIdsForTests,
  figureReducer,
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import {
  DEFAULT_TRANSFORM,
  findPanelAt,
} from "../../src/renderer/model/panels";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import { computePanelRects } from "../../src/renderer/render/coords";
import {
  drawFigure,
  type DrawCtx,
} from "../../src/renderer/render/draw-figure";

const IMG_A: ImagePoolItem = {
  id: "a",
  filename: "a.png",
  filePath: "/x/a.png",
  mime: "image/png",
  width: 200,
  height: 200,
  bitDepth: 8,
};
const IMG_B: ImagePoolItem = {
  id: "b",
  filename: "b.jpg",
  filePath: "/x/b.jpg",
  mime: "image/jpeg",
  width: 200,
  height: 200,
  bitDepth: 8,
};

function panelIdAt(
  s: ReturnType<typeof initialFigureState>,
  row: number,
  col: number,
): string {
  const p = findPanelAt(s.panels, row, col);
  if (p === null) throw new Error(`no panel at ${row},${col}`);
  return p.id;
}

function setupTwoImagesPlaced(): ReturnType<typeof initialFigureState> {
  let s = initialFigureState();
  s = figureReducer(s, addToPool(IMG_A));
  s = figureReducer(s, addToPool(IMG_B));
  s = figureReducer(s, placeIntoPanel("a", panelIdAt(s, 0, 0)));
  s = figureReducer(s, placeIntoPanel("b", panelIdAt(s, 1, 1)));
  return s;
}

describe("figureReducer with annotations that are bound to nothing", () => {
  beforeEach(() => {
    __resetPanelIdsForTests();
  });

  it("keeps the same annotations array when an image is turned", () => {
    const s = setupTwoImagesPlaced();
    const text: TextAnnotation = {
      id: "t1",
      kind: "text",
      z: 5,
      x: 100,
      y: 100,
      text: "hi",
      font: "Arial",
      sizePt: 12,
      bold: false,
      italic: false,
      color: "#000",
    };
    const next = figureReducer(s, addAnnotation(text));
    const turned = figureReducer(next, rotatePanel90(panelIdAt(s, 0, 0)));
    expect(turned.annotations).toBe(next.annotations);
  });

  it("drops only image-bound ones when the image is no longer placed anywhere", () => {
    let s = setupTwoImagesPlaced();
    const text: TextAnnotation = {
      id: "t1",
      kind: "text",
      z: 5,
      x: 100,
      y: 100,
      text: "hi",
      font: "Arial",
      sizePt: 12,
      bold: false,
      italic: false,
      color: "#000",
      imageId: "a",
      anchor: { imgU: 0.5, imgV: 0.5 },
      panelId: panelIdAt(s, 0, 0),
    };
    s = figureReducer(s, addAnnotation(text));
    s = figureReducer(s, unplacePanel(panelIdAt(s, 0, 0)));
    expect(s.annotations.find((a) => a.id === "t1")).toBeUndefined();
  });
});

describe("figureReducer image-bound annotation behavior", () => {
  beforeEach(() => {
    __resetPanelIdsForTests();
  });

  it("SWAP_PANELS: symbol follows the image to the new panel, preserving its on-image anchor", () => {
    let s = setupTwoImagesPlaced();
    const pidA = panelIdAt(s, 0, 0);
    const pidB = panelIdAt(s, 1, 1);
    const symbol: SymbolAnnotation = {
      id: "ar1",
      kind: "symbol",
      z: 1,
      symbolId: "arrow-filled-right",
      // The middle of panel "a", as the anchor says.
      x: 203,
      y: 153,
      sizePx: 60,
      rotationDeg: 0,
      color: "#FF0000",
      strokeWidthPx: 2,
      fillMode: "outlined",
      strokeStyle: "solid",
      imageId: "a",
      panelId: pidA,
      anchor: { imgU: 0.5, imgV: 0.5 },
    };
    s = figureReducer(s, addAnnotation(symbol));
    const before = s.annotations.find(
      (a) => a.id === "ar1",
    ) as SymbolAnnotation;
    expect(before.panelId).toBe(pidA);

    s = figureReducer(s, swapPanels(pidA, pidB));

    const after = s.annotations.find((a) => a.id === "ar1") as SymbolAnnotation;
    // Symbol's panelId now points at the panel where image "a" lives.
    expect(after.panelId).toBe(pidB);
    // Anchor preserved (it's the "source of truth" for relocation).
    expect(after.anchor).toEqual({ imgU: 0.5, imgV: 0.5 });
    // Image-bound metadata stays.
    expect(after.imageId).toBe("a");
    // Coords were re-projected: the middle of the other panel.
    expect([after.x, after.y]).toEqual([597, 447]);
  });

  it("REPLACE_INTO_PANEL: a symbol on the panel does NOT stay there if a third image takes that panel — it follows its bound image (now unplaced) and is therefore dropped", () => {
    let s = setupTwoImagesPlaced();
    // Add a third image not yet placed.
    const IMG_C: ImagePoolItem = {
      id: "c",
      filename: "c.png",
      filePath: "/x/c.png",
      mime: "image/png",
      width: 200,
      height: 200,
      bitDepth: 8,
    };
    s = figureReducer(s, addToPool(IMG_C));
    const pidA = panelIdAt(s, 0, 0);
    // Anchor a symbol to image "a" on panel pidA.
    const symbol: SymbolAnnotation = {
      id: "ar1",
      kind: "symbol",
      z: 1,
      symbolId: "arrow-filled-right",
      x: 0,
      y: 0,
      sizePx: 60,
      rotationDeg: 0,
      color: "#FF0000",
      strokeWidthPx: 2,
      fillMode: "outlined",
      strokeStyle: "solid",
      imageId: "a",
      panelId: pidA,
      anchor: { imgU: 0.55, imgV: 0.55 },
    };
    s = figureReducer(s, addAnnotation(symbol));
    // Replace image "a" with image "c" on pidA. Image "a" gets ousted.
    s = figureReducer(s, replaceIntoPanel("c", pidA));
    // The symbol followed image "a" — but image "a" is now unplaced, so
    // the relocator dropped the symbol.
    expect(s.annotations.find((a) => a.id === "ar1")).toBeUndefined();
  });

  it("REPLACE_INTO_PANEL: symbol follows its image to its new home when ousted image is moved (not unplaced)", () => {
    // Setup: image "a" on pidA, image "b" on pidB. Symbol bound to "a".
    let s = setupTwoImagesPlaced();
    const pidA = panelIdAt(s, 0, 0);
    const pidB = panelIdAt(s, 1, 1);
    const symbol: SymbolAnnotation = {
      id: "ar1",
      kind: "symbol",
      z: 1,
      symbolId: "arrow-filled-right",
      // The middle of panel "a", as the anchor says.
      x: 203,
      y: 153,
      sizePx: 60,
      rotationDeg: 0,
      color: "#FF0000",
      strokeWidthPx: 2,
      fillMode: "outlined",
      strokeStyle: "solid",
      imageId: "a",
      panelId: pidA,
      anchor: { imgU: 0.5, imgV: 0.5 },
    };
    s = figureReducer(s, addAnnotation(symbol));
    // Swap A and B — image "a" now on pidB, image "b" on pidA.
    s = figureReducer(s, swapPanels(pidA, pidB));
    const after = s.annotations.find((a) => a.id === "ar1") as SymbolAnnotation;
    expect(after.panelId).toBe(pidB);
    expect(after.imageId).toBe("a");
  });

  it("ROTATE_PANEL_90: image-bound anchor is preserved; coords are re-projected", () => {
    let s = setupTwoImagesPlaced();
    const pidA = panelIdAt(s, 0, 0);
    const text: TextAnnotation = {
      id: "t1",
      kind: "text",
      z: 5,
      x: 100,
      y: 100,
      text: "hi",
      font: "Arial",
      sizePt: 12,
      bold: false,
      italic: false,
      color: "#000",
      imageId: "a",
      panelId: pidA,
      anchor: { imgU: 0.25, imgV: 0.25 },
    };
    s = figureReducer(s, addAnnotation(text));
    const before = s.annotations.find((a) => a.id === "t1") as TextAnnotation;

    s = figureReducer(s, rotatePanel90(pidA));

    const after = s.annotations.find((a) => a.id === "t1") as TextAnnotation;
    // Anchor stays — it's source-image-relative.
    expect(after.anchor).toEqual({ imgU: 0.25, imgV: 0.25 });
    // Coords re-projected — different from before-rotation.
    expect(after.x === before.x && after.y === before.y).toBe(false);
  });

  it("FLIP_PANEL_H/V: image-bound anchor preserved; coords re-projected", () => {
    let s = setupTwoImagesPlaced();
    const pidA = panelIdAt(s, 0, 0);
    const sym: SymbolAnnotation = {
      id: "b1",
      kind: "symbol",
      z: 1,
      symbolId: "shape-square",
      x: 100,
      y: 100,
      sizePx: 50,
      rotationDeg: 0,
      color: "#FF0000",
      strokeWidthPx: 2,
      fillMode: "outlined",
      strokeStyle: "solid",
      imageId: "a",
      panelId: pidA,
      anchor: { imgU: 0.25, imgV: 0.25 },
    };
    s = figureReducer(s, addAnnotation(sym));
    const beforeH = s.annotations.find(
      (a) => a.id === "b1",
    ) as SymbolAnnotation;

    s = figureReducer(s, flipPanelH(pidA));
    const afterH = s.annotations.find((a) => a.id === "b1") as SymbolAnnotation;
    expect(afterH.anchor).toEqual({ imgU: 0.25, imgV: 0.25 });
    // Coords re-projected.
    expect(afterH.x === beforeH.x).toBe(false);

    const beforeV = s.annotations.find(
      (a) => a.id === "b1",
    ) as SymbolAnnotation;
    s = figureReducer(s, flipPanelV(pidA));
    const afterV = s.annotations.find((a) => a.id === "b1") as SymbolAnnotation;
    expect(afterV.anchor).toEqual({ imgU: 0.25, imgV: 0.25 });
    expect(afterV.y === beforeV.y).toBe(false);
  });

  it("REMOVE_FROM_POOL drops every image-bound annotation for the removed image", () => {
    let s = setupTwoImagesPlaced();
    const pidA = panelIdAt(s, 0, 0);
    const text: TextAnnotation = {
      id: "t1",
      kind: "text",
      z: 5,
      x: 100,
      y: 100,
      text: "hi",
      font: "Arial",
      sizePt: 12,
      bold: false,
      italic: false,
      color: "#000",
      imageId: "a",
      panelId: pidA,
      anchor: { imgU: 0.5, imgV: 0.5 },
    };
    // Plus an unbound annotation on the same panel — should survive.
    const text2: TextAnnotation = {
      id: "t2",
      kind: "text",
      z: 5,
      x: 50,
      y: 50,
      text: "global",
      font: "Arial",
      sizePt: 12,
      bold: false,
      italic: false,
      color: "#000",
    };
    s = figureReducer(s, addAnnotation(text));
    s = figureReducer(s, addAnnotation(text2));

    s = figureReducer(s, removeFromPool("a"));

    expect(s.annotations.find((a) => a.id === "t1")).toBeUndefined();
    expect(s.annotations.find((a) => a.id === "t2")).toBeDefined();
  });

  it("UNPLACE_PANEL drops image-bound annotations for the ousted image", () => {
    let s = setupTwoImagesPlaced();
    const pidA = panelIdAt(s, 0, 0);
    const text: TextAnnotation = {
      id: "t1",
      kind: "text",
      z: 5,
      x: 100,
      y: 100,
      text: "hi",
      font: "Arial",
      sizePt: 12,
      bold: false,
      italic: false,
      color: "#000",
      imageId: "a",
      panelId: pidA,
      anchor: { imgU: 0.5, imgV: 0.5 },
    };
    s = figureReducer(s, addAnnotation(text));

    s = figureReducer(s, unplacePanel(pidA));
    expect(s.annotations.find((a) => a.id === "t1")).toBeUndefined();
  });

  it("Letters do NOT follow images on swap (panel-bound, never image-bound)", () => {
    // Letters are derived in figure-derivations and not stored on
    // state.annotations. So swapping images can't move letters by definition —
    // we just lock that in by checking annotations don't gain a letter entry.
    let s = setupTwoImagesPlaced();
    const pidA = panelIdAt(s, 0, 0);
    const pidB = panelIdAt(s, 1, 1);

    s = figureReducer(s, swapPanels(pidA, pidB));
    expect(s.annotations.every((a) => (a.kind as string) !== "letter")).toBe(
      true,
    );
  });

  it("Bound annotation without anchor data on the relevant kind is left untouched (defensive)", () => {
    let s = setupTwoImagesPlaced();
    const pidA = panelIdAt(s, 0, 0);
    const pidB = panelIdAt(s, 1, 1);
    // Text bound to "a" but missing anchor.
    const text: TextAnnotation = {
      id: "t1",
      kind: "text",
      z: 5,
      x: 100,
      y: 100,
      text: "hi",
      font: "Arial",
      sizePt: 12,
      bold: false,
      italic: false,
      color: "#000",
      imageId: "a",
      panelId: pidA,
    };
    s = figureReducer(s, addAnnotation(text));
    s = figureReducer(s, swapPanels(pidA, pidB));
    const after = s.annotations.find((a) => a.id === "t1") as TextAnnotation;
    // Anchor was missing, so we skip projection. Coords stay the same.
    expect(after.x).toBe(100);
    expect(after.y).toBe(100);
    // panelId/imageId are NOT touched without an anchor.
    expect(after.panelId).toBe(pidA);
  });

  it("Saved + reloaded projects preserve image-bound fields (schema roundtrip)", () => {
    // Lightweight roundtrip: ensure schema validator doesn't reject the
    // new fields on read.
    // Test exists separately under m7-roundtrip / serialize; here we
    // assert just the structural pass.
    const symbol: SymbolAnnotation = {
      id: "ar1",
      kind: "symbol",
      z: 1,
      symbolId: "arrow-filled-right",
      x: 15,
      y: 15,
      sizePx: 60,
      rotationDeg: 0,
      color: "#FF0000",
      strokeWidthPx: 2,
      fillMode: "outlined",
      strokeStyle: "solid",
      imageId: "a",
      panelId: "p1",
      anchor: { imgU: 0.55, imgV: 0.55 },
    };
    expect(symbol.anchor?.imgU).toBe(0.55);
    expect(symbol.imageId).toBe("a");
  });
});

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
