import { describe, expect, it } from "vitest";
import {
  mergeCells,
  relinkPoolImage,
  resetToUniformGridAction,
  resizeGrid,
  resizePanelFreeformAction,
  setGutterPx,
  setOuterGutter,
  setPanelCrop,
  setPanelTransform,
  setTrackWeightAction,
  swapPanels,
  type FigureAction,
} from "../../src/renderer/model/figure-actions";
import {
  figureReducer,
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { snapTransform } from "../../src/renderer/model/framing";
import { figureToSource } from "../../src/renderer/model/panel-geometry";
import {
  DEFAULT_TRANSFORM,
  type PanelTransform,
} from "../../src/renderer/model/panels";
import { visiblePicture } from "../../src/renderer/render/scalebar";
import { CANVAS, hitFigure, image } from "../helpers/figures";

const WIDE = { ...image("img"), width: 1600, height: 400 };

function figureWith(transform: Partial<PanelTransform>): FigureState {
  const blank = initialFigureState();
  return {
    ...blank,
    pool: [WIDE],
    panels: blank.panels.map((panel, i) =>
      i === 0
        ? {
            ...panel,
            imageId: "img",
            transform: { ...DEFAULT_TRANSFORM, ...transform },
          }
        : panel,
    ),
  };
}

function run(state: FigureState, ...actions: FigureAction[]): FigureState {
  return actions.reduce((s, a) => figureReducer(s, a), state);
}

function shown(state: FigureState) {
  const panel = state.panels.find((p) => p.imageId === "img")!;
  const rect = hitFigure(state).panelRectsById.get(panel.id)!;
  const transform = panel.transform!;
  const item = state.pool[0]!;
  const picture = visiblePicture(rect, transform, item);
  return {
    transform,
    /** Of the panel's area. */
    covered: picture === null ? 0 : (picture.w * picture.h) / (rect.w * rect.h),
    /** The spot of the picture in the middle of the panel. */
    middle: figureToSource(
      rect,
      transform,
      item.width,
      item.height,
      rect.x + rect.w / 2,
      rect.y + rect.h / 2,
    ),
  };
}

describe("a picture that fills its panel", () => {
  const CASES: [string, (id: string, others: string[]) => FigureAction[]][] = [
    ["a wider column", () => [setTrackWeightAction("col", 0, 0.8)]],
    ["a lower row", () => [setTrackWeightAction("row", 0, 0.2)]],
    ["more columns", () => [resizeGrid(2, 3)]],
    ["a wider gutter", () => [setGutterPx(40)]],
    ["no outer gutter", () => [setOuterGutter(false)]],
    [
      "a dragged corner",
      (id) => [resizePanelFreeformAction(id, "br", 150, -80, CANVAS)],
    ],
    [
      "a merge",
      () => [
        mergeCells([
          { row: 0, col: 0 },
          { row: 0, col: 1 },
        ]),
      ],
    ],
    [
      "a move to a panel of another size",
      (id, others) => [
        setTrackWeightAction("col", 0, 0.2),
        swapPanels(id, others[0]!),
      ],
    ],
    [
      "equal columns again",
      () => [setTrackWeightAction("col", 0, 0.8), resetToUniformGridAction()],
    ],
    ["a crop", (id) => [setPanelCrop(id, { x: 0.4, y: 0, w: 0.2, h: 1 })]],
    [
      "a file of another shape",
      () => [
        relinkPoolImage("img", {
          filePath: "/x/b.png",
          mime: "image/png",
          width: 1600,
          height: 800,
          bitDepth: 8,
          stamp: { bytes: 2, mtimeMs: 2 },
        }),
      ],
    ],
  ];

  it.each(CASES)("still does after %s", (_name, actions) => {
    const start = figureWith({ fit: "cover" });
    const [id, ...others] = start.panels.map((p) => p.id);
    // As far to the left as it goes.
    const moved = run(
      start,
      setPanelTransform(id!, {
        ...DEFAULT_TRANSFORM,
        fit: "cover",
        panX: -9999,
      }),
    );
    expect(shown(moved).covered).toBeCloseTo(1, 9);
    expect(shown(moved).transform.panX).toBeLessThan(-100);
    const after = run(moved, ...actions(id!, others));
    expect(shown(after).covered).toBeCloseTo(1, 9);
  });

  it("keeps the object of a picture that nothing happened to", () => {
    const start = figureWith({ fit: "cover", panX: -10 });
    const next = run(start, setTrackWeightAction("row", 0, 0.5));
    expect(next.panels).toBe(start.panels);
  });
});

describe("a framed picture in Fit", () => {
  it("has the same spot in the middle after more columns", () => {
    const start = figureWith({ zoom: 2.44, panX: -200, panY: -60 });
    const before = shown(start).middle!;
    const after = shown(run(start, resizeGrid(4, 4))).middle!;
    expect(after.sx).toBeCloseTo(before.sx, 6);
    expect(after.sy).toBeCloseTo(before.sy, 6);
  });

  it("stays in sight in a narrow panel", () => {
    const start = figureWith({ zoom: 2.44, panX: 440 });
    const [id, other] = start.panels.map((p) => p.id);
    const moved = run(
      start,
      setTrackWeightAction("col", 0, 0.85),
      swapPanels(id!, other!),
    );
    expect(shown(moved).covered).toBeGreaterThan(0.1);
  });
});

describe("snapTransform", () => {
  const contain = (panX: number, panY: number, zoom = 1): PanelTransform => ({
    ...DEFAULT_TRANSFORM,
    panX,
    panY,
    zoom,
  });

  it("keeps the middle of a picture in Fit in its panel", () => {
    // Drawn 100 × 50 in 100 × 80.
    expect(snapTransform(contain(999, -999), 100, 80, 200, 100)).toMatchObject({
      panX: 50,
      panY: -40,
    });
    const free = contain(20, -10);
    expect(snapTransform(free, 100, 80, 200, 100)).toBe(free);
  });

  it("lets every part of a zoomed picture be brought to the middle", () => {
    // Drawn 400 × 200.
    expect(
      snapTransform(contain(999, -999, 4), 100, 80, 200, 100),
    ).toMatchObject({ panX: 200, panY: -100 });
  });

  it("goes by the cropped part, whose edges are the picture's", () => {
    const crop = { x: 0, y: 0.4, w: 1, h: 0.2 };
    const strip = { ...contain(9999, 0), fit: "cover" as const, crop };
    // 800 × 120 of an 800 × 600 picture, drawn 3840 × 576 in 382 × 576.
    expect(snapTransform(strip, 382, 576, 800, 600).panX).toBeCloseTo(1729, 6);
  });
});
