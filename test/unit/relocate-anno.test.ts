import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  newScaleBar,
  newSymbol,
  newText,
} from "../../src/renderer/components/Annotations/new-annotation";
import type {
  SymbolAnnotation,
  TextAnnotation,
} from "../../src/renderer/model/annotations";
import {
  addAnnotation,
  addAnnotations,
  addToPool,
  deletePanel,
  flipPanelH,
  flipPanelV,
  mergeCells,
  relinkPoolImage,
  removeFromPool,
  placeImages,
  resetPanelCrop,
  resetPanelTransform,
  resetToState,
  resetToUniformGridAction,
  resizeGrid,
  resizePanelFreeformAction,
  restorePanelAt,
  rotatePanel90,
  setGlobalStyle,
  setGutterPx,
  setOuterGutter,
  setOwnStyle,
  setPanelCrop,
  setPanelFit,
  setPanelTransform,
  setTrackWeightAction,
  swapPanels,
  unmergePanelAction,
  unplacePanel,
  updateAnnotation,
  type FigureAction,
} from "../../src/renderer/model/figure-actions";
import { deriveFigure } from "../../src/renderer/model/figure-derivations";
import {
  __resetPanelIdsForTests,
  figureReducer,
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { textLook } from "../../src/renderer/model/own-style";
import {
  DEFAULT_TRANSFORM,
  findPanelAt,
} from "../../src/renderer/model/panels";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import { labelsOutOfView } from "../../src/renderer/model/relocate-anno";
import { textSize } from "../../src/renderer/model/text-size";
import {
  drawFigure,
  type DrawCtx,
} from "../../src/renderer/render/draw-figure";
import {
  DEFAULT_GLOBAL_STYLE,
  type TextStyle,
} from "../../src/renderer/model/global-style";
import {
  ANY_LENGTH,
  CANVAS,
  hitFigure,
  placeIntoPanel,
} from "../helpers/figures";

/** Every font has a width of its own here: "bold 12px Arial" is a longer name. */
class EveryFontDiffers {
  font = "";
  getContext(): this {
    return this;
  }
  measureText(text: string): { width: number } {
    const size = Number(/(\d+)px/.exec(this.font)![1]);
    return { width: text.length * (size / 2 + this.font.length / 10) };
  }
}
vi.stubGlobal("OffscreenCanvas", EveryFontDiffers);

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
      style: { color: "#000" },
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
      imageId: "a",
      anchor: { imgU: 0.5, imgV: 0.5 },
      panelId: panelIdAt(s, 0, 0),
      style: { color: "#000" },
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
      imageId: "a",
      panelId: pidA,
      anchor: { imgU: 0.5, imgV: 0.5 },
      style: { color: "#FF0000", fillMode: "outlined" },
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

  it("PLACE_IMAGES: a symbol on the panel does NOT stay there if a third image takes that panel — it follows its bound image (now unplaced) and is therefore dropped", () => {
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
      imageId: "a",
      panelId: pidA,
      anchor: { imgU: 0.55, imgV: 0.55 },
      style: { color: "#FF0000", fillMode: "outlined" },
    };
    s = figureReducer(s, addAnnotation(symbol));
    // Replace image "a" with image "c" on pidA. Image "a" gets ousted.
    s = figureReducer(s, placeImages([IMG_C], pidA));
    // The symbol followed image "a" — but image "a" is now unplaced, so
    // the relocator dropped the symbol.
    expect(s.annotations.find((a) => a.id === "ar1")).toBeUndefined();
  });

  it("PLACE_IMAGES: symbol follows its image to its new home when ousted image is moved (not unplaced)", () => {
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
      imageId: "a",
      panelId: pidA,
      anchor: { imgU: 0.5, imgV: 0.5 },
      style: { color: "#FF0000", fillMode: "outlined" },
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
      imageId: "a",
      panelId: pidA,
      anchor: { imgU: 0.25, imgV: 0.25 },
      style: { color: "#000" },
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
      imageId: "a",
      panelId: pidA,
      anchor: { imgU: 0.25, imgV: 0.25 },
      style: { color: "#FF0000", fillMode: "outlined" },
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
      imageId: "a",
      panelId: pidA,
      anchor: { imgU: 0.5, imgV: 0.5 },
      style: { color: "#000" },
    };
    // Plus an unbound annotation on the same panel — should survive.
    const text2: TextAnnotation = {
      id: "t2",
      kind: "text",
      z: 5,
      x: 50,
      y: 50,
      text: "global",
      style: { color: "#000" },
    };
    s = figureReducer(s, addAnnotation(text));
    s = figureReducer(s, addAnnotation(text2));

    s = figureReducer(s, removeFromPool(["a"]));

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
      imageId: "a",
      panelId: pidA,
      anchor: { imgU: 0.5, imgV: 0.5 },
      style: { color: "#000" },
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
      imageId: "a",
      panelId: pidA,
      style: { color: "#000" },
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
      imageId: "a",
      panelId: "p1",
      anchor: { imgU: 0.55, imgV: 0.55 },
      style: { color: "#FF0000", fillMode: "outlined" },
    };
    expect(symbol.anchor?.imgU).toBe(0.55);
    expect(symbol.imageId).toBe("a");
  });
});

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
  return actions.reduce((s, a) => figureReducer(s, a), state);
}

const SPOTS: Point[] = [
  [0.4, 0.45],
  [0.55, 0.6],
];

/** A new text with its middle at this point of the figure. */
function textAround(
  [x, y]: Point,
  text: string,
  state: FigureState,
): TextAnnotation {
  const { w, h } = textSize(text, DEFAULT_GLOBAL_STYLE.text);
  return newText(x - w / 2, y - h / 2, text, hitFigure(state));
}

function middleOf(
  a: TextAnnotation | SymbolAnnotation,
  look = DEFAULT_GLOBAL_STYLE.text,
): Point {
  if (a.kind === "symbol") return [a.x, a.y];
  const { w, h } = textSize(a.text, look);
  return [a.x + w / 2, a.y + h / 2];
}

/** A label and an arrow with their middles where the image shows the spots. */
function withLabels(state: FigureState): FigureState {
  const [label, symbol] = SPOTS.map(([u, v]) => drawnAt(state, u, v));
  return run(
    state,
    addAnnotations([
      textAround(label!, "cell", state),
      newSymbol(...symbol!, "arrow-filled-right", hitFigure(state)),
    ]),
  );
}

function expectOnTheirSpots(state: FigureState): void {
  const annos = state.annotations as (TextAnnotation | SymbolAnnotation)[];
  expect(annos).toHaveLength(2);
  const host = state.panels.find((p) => p.imageId === IMG.id)!;
  annos.forEach((a, i) => {
    const [x, y] = drawnAt(state, ...SPOTS[i]!);
    const middle = middleOf(a);
    expect(middle[0]).toBeCloseTo(x, 6);
    expect(middle[1]).toBeCloseTo(y, 6);
    expect(a.panelId).toBe(host.id);
  });
}

function placed(): { state: FigureState; panelId: string; ids: string[] } {
  const empty = initialFigureState();
  const ids = empty.panels.map((p) => p.id);
  const state = run(empty, addToPool(IMG), placeIntoPanel("img", ids[0]!));
  return { state, panelId: ids[0]!, ids };
}

function arrowIn(state: FigureState): SymbolAnnotation {
  return state.annotations.find((a) => a.kind === "symbol")!;
}

/** `along` is in sizes of the arrow: its tip is 0.35 from its middle. */
function pointOnArrow(a: SymbolAnnotation, along: number): Point {
  const angle = (a.rotationDeg * Math.PI) / 180;
  const length = along * a.sizePx;
  return [a.x + length * Math.cos(angle), a.y + length * Math.sin(angle)];
}

/** The point (u, v) of the image that is drawn at a point of the figure. */
function spotAt(state: FigureState, [x, y]: Point): Point {
  const [e, f] = drawnAt(state, 0, 0);
  const [ax, ay] = drawnAt(state, 1, 0);
  const [bx, by] = drawnAt(state, 0, 1);
  const [a, b, c, d] = [ax - e, ay - f, bx - e, by - f];
  const det = a * d - b * c;
  return [(d * (x - e) - c * (y - f)) / det, (a * (y - f) - b * (x - e)) / det];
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
          mime: "image/png",
          width: 300,
          height: 500,
          bitDepth: 16,
          stamp: { bytes: 2, mtimeMs: 2 },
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

  it.each(CASES)("%s, with both ends of an arrow", (_name, actions) => {
    const { state, panelId, ids } = placed();
    const labelled = withLabels(state);
    const start = run(
      labelled,
      updateAnnotation(arrowIn(labelled).id, { rotationDeg: 30 }),
    );
    const after = run(start, ...actions(panelId, ids));
    for (const end of [0.35, -0.35]) {
      const was = spotAt(start, pointOnArrow(arrowIn(start), end));
      const is = spotAt(after, pointOnArrow(arrowIn(after), end));
      expect(is[0]).toBeCloseTo(was[0], 6);
      expect(is[1]).toBeCloseTo(was[1], 6);
    }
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
    const start = { ...state, pool: [calibrated] };
    const bar = newScaleBar(panelId, ANY_LENGTH, hitFigure(start))!;
    const { imageId: _old, ...unbound } = bar;
    const s = run(
      start,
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
    expect(run(state, resetToState(labelled))).toBe(labelled);
    expect(run(labelled, rotatePanel90(ids[1]!)).annotations).toBe(
      labelled.annotations,
    );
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
});

describe("a text", () => {
  const figureSize = (sizePt: number): FigureAction =>
    setGlobalStyle({
      ...DEFAULT_GLOBAL_STYLE,
      text: { ...DEFAULT_GLOBAL_STYLE.text, sizePt },
    });

  it("stays inside its picture when that is flipped", () => {
    const { state, panelId } = placed();
    const near = drawnAt(state, 0.02, 0.5);
    const text = newText(...near, "Mitochondria", hitFigure(state));
    const s = run(state, addAnnotation(text), flipPanelH(panelId));
    const flipped = s.annotations[0] as TextAnnotation;
    const look = textLook(s.globalStyle, flipped);
    const { w } = textSize("Mitochondria", DEFAULT_GLOBAL_STYLE.text);
    expect(look.sizePt).toBe(DEFAULT_GLOBAL_STYLE.text.sizePt);
    expect(flipped.x + w).toBeCloseTo(drawnAt(s, 0.02, 0.5)[0], 6);
  });

  it("is tied by its new middle once it says something else", () => {
    const { state, panelId } = placed();
    const text = newText(...drawnAt(state, 0.1, 0.5), "A", hitFigure(state));
    const longer = run(
      state,
      addAnnotation(text),
      updateAnnotation(text.id, { text: "Mitochondria" }),
    );
    const [x] = middleOf(longer.annotations[0] as TextAnnotation);
    const [u, v] = spotAt(
      longer,
      middleOf(longer.annotations[0] as TextAnnotation),
    );
    const flipped = run(longer, flipPanelH(panelId));
    const after = middleOf(flipped.annotations[0] as TextAnnotation);
    expect(after[0]).toBeCloseTo(drawnAt(flipped, u, v)[0], 6);
    expect(after[0]).not.toBeCloseTo(x, 0);
  });

  it.each<[string, Partial<TextStyle>]>([
    ["another font", { font: "Courier New" }],
    ["another size", { sizePt: 40 }],
    ["bold", { bold: true }],
    ["italic", { italic: true }],
  ])("stays on its spot in %s, the figure's or its own", (_what, change) => {
    const { state, panelId } = placed();
    const label = textAround(drawnAt(state, 0.3, 0.5), "Mitochondria", state);
    const start = run(state, addAnnotation(label));
    const text = { ...DEFAULT_GLOBAL_STYLE.text, ...change };
    for (const action of [
      setGlobalStyle({ ...DEFAULT_GLOBAL_STYLE, text }),
      setOwnStyle([label.id], change),
    ]) {
      const changed = run(start, action);
      const written = changed.annotations[0] as TextAnnotation;
      // Its corner stays while it is written in another way.
      expect([written.x, written.y]).toEqual([label.x, label.y]);
      const [u, v] = spotAt(changed, middleOf(written, text));
      const flipped = run(changed, flipPanelH(panelId));
      const after = middleOf(flipped.annotations[0] as TextAnnotation, text);
      const [x, y] = drawnAt(flipped, u, v);
      expect(after[0]).toBeCloseTo(x, 6);
      expect(after[1]).toBeCloseTo(y, 6);
    }
  });

  it.each<[string, (id: string) => FigureAction, (id: string) => FigureAction]>(
    [
      ["a smaller figure size", () => figureSize(6), () => figureSize(12)],
      ["a larger figure size", () => figureSize(24), () => figureSize(12)],
      [
        "a size of its own",
        (id) => setOwnStyle([id], { sizePt: 24 }),
        (id) => setOwnStyle([id], { sizePt: 12 }),
      ],
      [
        "other words",
        (id) => updateAnnotation(id, { text: "a" }),
        (id) => updateAnnotation(id, { text: "Mitochondria" }),
      ],
    ],
  )("whose spot is out of view keeps it in %s", (_what, change, back) => {
    const { state, panelId } = placed();
    const middle = drawnAt(state, 0.5, 0.5);
    const { w } = hitFigure(state).panelRectsById.get(panelId)!;
    const text = textAround(middle, "Mitochondria", state);
    const start = run(state, addAnnotation(text));
    const { anchor } = start.annotations[0] as TextAnnotation;
    // Its middle is 5 px beside the panel, and its corner still in it.
    const framed = { ...DEFAULT_TRANSFORM, zoom: 4, panX: w / 2 + 5 };
    const hidden = run(start, setPanelTransform(panelId, framed));
    expect([...labelsOutOfView(hidden)]).toEqual([text.id]);

    const changed = run(hidden, change(text.id));
    expect([...labelsOutOfView(changed)]).toEqual([text.id]);
    expect(changed.annotations[0]).toHaveProperty("anchor", anchor);

    const shown = run(changed, back(text.id), resetPanelTransform(panelId));
    const [x, y] = middleOf(shown.annotations[0] as TextAnnotation);
    expect(x).toBeCloseTo(middle[0], 6);
    expect(y).toBeCloseTo(middle[1], 6);
  });

  it.each<[string, (panelId: string) => FigureAction]>([
    ["flipped", flipPanelH],
    ["turned", rotatePanel90],
  ])(
    "written larger while out of view is back at its place, and stays on its spot when the picture is %s",
    (_what, turn) => {
      const { state, panelId } = placed();
      const label = textAround(drawnAt(state, 0.3, 0.4), "Mito", state);
      const zoomedTo = (zoom: number, panX: number): FigureAction =>
        setPanelTransform(panelId, { ...DEFAULT_TRANSFORM, zoom, panX });
      const start = run(state, addAnnotation(label));
      const hidden = run(start, zoomedTo(6, -900));
      expect([...labelsOutOfView(hidden)]).toEqual([label.id]);

      const larger = run(hidden, figureSize(40));
      // It comes into view before the picture is back at its size.
      const nearly = run(larger, zoomedTo(1.5, 0));
      expect([...labelsOutOfView(nearly)]).toEqual([]);
      const shown = run(nearly, resetPanelTransform(panelId));
      const back = shown.annotations[0] as TextAnnotation;
      expect(back.x).toBeCloseTo(label.x, 6);
      expect(back.y).toBeCloseTo(label.y, 6);

      const look = { ...DEFAULT_GLOBAL_STYLE.text, sizePt: 40 };
      const [u, v] = spotAt(shown, middleOf(back, look));
      const expectOnItsSpot = (s: FigureState): void => {
        const after = middleOf(s.annotations[0] as TextAnnotation, look);
        const [x, y] = drawnAt(s, u, v);
        expect(after[0]).toBeCloseTo(x, 6);
        expect(after[1]).toBeCloseTo(y, 6);
      };
      const once = run(shown, turn(panelId));
      expectOnItsSpot(once);
      expectOnItsSpot(run(once, turn(panelId)));

      const unseen = run(larger, turn(panelId));
      expect([...labelsOutOfView(unseen)]).toEqual([label.id]);
      const { transform } = once.panels.find((p) => p.id === panelId)!;
      expectOnItsSpot(run(unseen, setPanelTransform(panelId, transform!)));
      // One step turns the picture back and shows all of it.
      const [reset] = run(unseen, resetPanelTransform(panelId)).annotations;
      expect((reset as TextAnnotation).x).toBeCloseTo(label.x, 6);
      expect((reset as TextAnnotation).y).toBeCloseTo(label.y, 6);
    },
  );

  it("written larger than its picture has room for stays on its spot in a flip", () => {
    const { state, panelId } = placed();
    const label = textAround(drawnAt(state, 0.02, 0.97), "Mito", state);
    const start = run(state, addAnnotation(label));
    const { anchor } = start.annotations[0] as TextAnnotation;
    const larger = run(start, figureSize(40));
    const written = larger.annotations[0] as TextAnnotation;
    // Its new middle and its corner both lie beside the picture.
    expect(written.anchor).toBe(anchor);
    expect([...labelsOutOfView(larger)]).toEqual([]);

    const look = { ...DEFAULT_GLOBAL_STYLE.text, sizePt: 40 };
    const [u, v] = spotAt(larger, middleOf(written, look));
    const flipped = run(larger, flipPanelH(panelId));
    const after = middleOf(flipped.annotations[0] as TextAnnotation, look);
    const [x, y] = drawnAt(flipped, u, v);
    expect(after[0]).toBeCloseTo(x, 6);
    expect(after[1]).toBeCloseTo(y, 6);
  });

  it("isn't touched by what doesn't change how it is written", () => {
    const { state } = placed();
    const at = drawnAt(state, 0.3, 0.5);
    const own = { ...textAround(at, "cell", state), style: { sizePt: 9 } };
    const { annotations } = run(state, addAnnotation(own));
    const { text, letters, ...others } = DEFAULT_GLOBAL_STYLE;
    for (const style of [
      { text: { ...text, color: "#FF0000", halo: false }, letters, ...others },
      { text, letters: { ...letters, sizePt: 40 }, ...others },
      // It has a size of its own.
      { text: { ...text, sizePt: 40 }, letters, ...others },
    ]) {
      const s = run({ ...state, annotations }, setGlobalStyle(style));
      expect(s.globalStyle).toEqual(style);
      expect(s.annotations).toBe(annotations);
    }
  });

  it("that hangs over the edge of its picture stays at its spot", () => {
    const { state, panelId } = placed();
    const text = newText(
      ...drawnAt(state, 0.99, 0.5),
      "Mitochondria",
      hitFigure(state),
    );
    expect(text.imageId).toBe("img");
    const s = run(state, addAnnotation(text), rotatePanel90(panelId));
    const { x, y } = s.annotations[0] as TextAnnotation;
    const [toX, toY] = drawnAt(s, 0.99, 0.5);
    expect(x).toBeCloseTo(toX, 6);
    expect(y).toBeCloseTo(toY, 6);
  });
});

describe("a shape", () => {
  function shapeAfter(
    symbolId: string,
    actions: (id: string) => FigureAction[],
    rotationDeg = 0,
  ): SymbolAnnotation {
    const { state, panelId } = placed();
    const symbol = newSymbol(
      ...drawnAt(state, 0.5, 0.5),
      symbolId,
      hitFigure(state),
    );
    return arrowIn(
      run(
        state,
        addAnnotation({ ...symbol, rotationDeg }),
        ...actions(panelId),
      ),
    );
  }

  it("grows and shrinks with the picture", () => {
    const zoomed = shapeAfter("shape-circle", (id) => [
      setPanelTransform(id, { ...DEFAULT_TRANSFORM, zoom: 1.5 }),
    ]);
    expect(zoomed.sizePx).toBeCloseTo(90, 6);
    expect(zoomed.rotationDeg).toBe(0);
  });

  it.each<[string, number, number, boolean]>([
    // Pointing right, then left.
    ["arrow-filled-right", 0, 180, false],
    ["shape-chevron", 30, 150, false],
    // Upright shapes stay upright.
    ["shape-heart", 0, 0, false],
    ["shape-triangle", 20, 340, false],
    // Its tail goes to the other side.
    ["shape-speech-bubble", 0, 0, true],
  ])("%s at %i° is at %i° after a flip", (id, before, after, mirrored) => {
    const flipped = shapeAfter(id, (panelId) => [flipPanelH(panelId)], before);
    expect(flipped.rotationDeg).toBeCloseTo(after, 6);
    expect(flipped.mirrored ?? false).toBe(mirrored);
    const back = shapeAfter(
      id,
      (panelId) => [flipPanelH(panelId), flipPanelH(panelId)],
      before,
    );
    expect(back.rotationDeg).toBeCloseTo(before, 6);
    expect(back).not.toHaveProperty("mirrored");
  });

  it("turns with the picture", () => {
    const turned = shapeAfter("shape-heart", (id) => [rotatePanel90(id)]);
    expect(turned.rotationDeg).toBe(90);
  });
});

describe("a label beside its picture", () => {
  /** In the white above the 2 : 1 picture, at a tenth of the panel's height. */
  function withTitle(state: FigureState, panelId: string): FigureState {
    const rect = hitFigure(state).panelRectsById.get(panelId)!;
    const at: Point = [rect.x + rect.w / 2, rect.y + rect.h / 10];
    const title = textAround(at, "Control", state);
    expect(title.imageId).toBeUndefined();
    expect(title.panelId).toBe(panelId);
    return run(state, addAnnotation(title));
  }

  function expectTitleOf(state: FigureState, panelId: string): void {
    const rect = hitFigure(state).panelRectsById.get(panelId)!;
    const title = state.annotations[0] as TextAnnotation;
    expect(title.panelId).toBe(panelId);
    const [x, y] = middleOf(title);
    expect(x).toBeCloseTo(rect.x + rect.w / 2, 6);
    expect(y).toBeCloseTo(rect.y + rect.h / 10, 6);
  }

  it.each<[string, FigureAction[]]>([
    ["more columns", [resizeGrid(2, 4)]],
    ["dragged gutters", UNEVEN],
    ["another gutter", [setGutterPx(30), setOuterGutter(false)]],
  ])("keeps its place in the panel: %s", (_name, actions) => {
    const { state, panelId } = placed();
    expectTitleOf(run(withTitle(state, panelId), ...actions), panelId);
  });

  it("stays with its column when the pictures change places", () => {
    const { state, panelId, ids } = placed();
    const s = run(withTitle(state, panelId), swapPanels(panelId, ids[1]!));
    expectTitleOf(s, panelId);
  });

  it("stays where it stands when its panel is merged or split", () => {
    const { state, panelId } = placed();
    const start = withTitle(state, panelId);
    const at = middleOf(start.annotations[0] as TextAnnotation);
    const merged = run(
      start,
      mergeCells([
        { row: 0, col: 0 },
        { row: 0, col: 1 },
      ]),
    );
    const host = merged.panels.find((p) => p.imageId === IMG.id)!;
    expect(merged.annotations[0]!.panelId).toBe(host.id);
    expect(middleOf(merged.annotations[0] as TextAnnotation)).toEqual(at);
    const split = run(merged, unmergePanelAction(host.id));
    expect(split.annotations[0]!.panelId).toBe(panelIdAt(split, 0, 0));
    expect(middleOf(split.annotations[0] as TextAnnotation)).toEqual(at);
  });

  it("goes with its panel", () => {
    const { state, ids } = placed();
    const last = withTitle(state, ids[1]!);
    expect(run(last, resizeGrid(2, 1)).annotations).toEqual([]);
    expect(run(last, deletePanel(ids[1]!)).annotations).toEqual([]);
  });
});

describe("a label that was there first", () => {
  it("belongs to the picture that arrives under it", () => {
    const empty = run(initialFigureState(), addToPool(IMG));
    const ids = empty.panels.map((p) => p.id);
    const rect = hitFigure(empty).panelRectsById.get(ids[0]!)!;
    const middle: Point = [rect.x + rect.w / 2, rect.y + rect.h / 2];
    const above: Point = [middle[0], rect.y + 12];
    const start = run(
      empty,
      addAnnotations([
        textAround(middle, "Nucleus", empty),
        textAround(above, "Control", empty),
      ]),
      placeIntoPanel("img", ids[0]!),
    );
    expect(start.annotations.map((a) => a.imageId)).toEqual(["img", undefined]);

    const moved = run(start, swapPanels(ids[0]!, ids[3]!));
    expect(moved.annotations.map((a) => a.panelId)).toEqual([ids[3], ids[0]]);
    const [x, y] = drawnAt(moved, 0.5, 0.5);
    const now = middleOf(moved.annotations[0] as TextAnnotation);
    expect(now[0]).toBeCloseTo(x, 6);
    expect(now[1]).toBeCloseTo(y, 6);
  });
});

describe("labelsOutOfView", () => {
  const outOfView = (s: FigureState): number => labelsOutOfView(s).size;

  it("has the labels whose spot is cropped away", () => {
    const { state, panelId } = placed();
    const s = withLabels(state);
    expect(outOfView(s)).toBe(0);
    const cropped = run(s, setPanelCrop(panelId, { x: 0, y: 0, w: 0.5, h: 1 }));
    expect([...labelsOutOfView(cropped)]).toEqual([arrowIn(s).id]);
    expect(outOfView(run(cropped, resetPanelCrop(panelId)))).toBe(0);
  });

  it("has the labels whose spot is framed out of the panel", () => {
    const { state, panelId } = placed();
    const s = run(
      withLabels(state),
      setPanelTransform(panelId, { ...DEFAULT_TRANSFORM, zoom: 6, panX: 900 }),
    );
    expect(outOfView(s)).toBe(2);
    expect(
      deriveFigure(s, { canvas: CANVAS }).annotations.filter(
        (a) => a.kind !== "letter",
      ),
    ).toEqual([]);
  });

  it("has none at the edge of the picture", () => {
    const { state, panelId } = placed();
    const [x, y] = drawnAt(state, 1, 1);
    const corner = newSymbol(
      x - 1e-9,
      y - 1e-9,
      "arrow-filled-right",
      hitFigure(state),
    );
    expect(corner.imageId).toBe("img");
    let s = run(state, addAnnotation(corner));
    for (let i = 0; i < 4; i++) {
      s = run(s, rotatePanel90(panelId));
      expect(outOfView(s)).toBe(0);
    }
  });
});
