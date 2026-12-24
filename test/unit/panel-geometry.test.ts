import { describe, it, expect } from "vitest";
import {
  baseScale,
  computePanelRectMap,
  figureToSource,
  placedScale,
  rotatedImageDims,
  sourceToFigure,
} from "../../src/renderer/model/panel-geometry";
import type { GridLayout } from "../../src/renderer/model/grid-layout";
import {
  DEFAULT_TRANSFORM,
  type FitMode,
  type Panel,
  type PanelTransform,
  type Rotation,
} from "../../src/renderer/model/panels";

function panel(id: string, row: number, col: number, more?: Partial<Panel>) {
  return { id, row, col, rowSpan: 1, colSpan: 1, ...more };
}

const UNEVEN: GridLayout = {
  kind: "uniform",
  colWeights: [0.25, 0.75],
  rowWeights: [0.25, 0.75],
};
const GRID = { rows: 2, cols: 2, gutterPx: 12, outerGutter: true };

describe("computePanelRectMap", () => {
  const PANELS = [
    panel("top", 0, 0, { colSpan: 2 }),
    panel("c", 1, 0),
    panel("d", 1, 1),
  ];

  it("follows the row and column weights, and spans the gutter in a merge", () => {
    const grid = { ...GRID, layout: UNEVEN };
    expect(computePanelRectMap(grid, PANELS, 800, 600)).toEqual({
      top: { x: 12, y: 12, w: 776, h: 141 },
      c: { x: 12, y: 165, w: 191, h: 423 },
      d: { x: 215, y: 165, w: 573, h: 423 },
    });
  });

  it("reaches the edges without an outer gutter", () => {
    const grid = { ...GRID, outerGutter: false, layout: UNEVEN };
    expect(computePanelRectMap(grid, PANELS, 800, 600)).toEqual({
      top: { x: 0, y: 0, w: 800, h: 147 },
      c: { x: 0, y: 159, w: 197, h: 441 },
      d: { x: 209, y: 159, w: 591, h: 441 },
    });
  });

  it("takes the rects of a free layout, even when one is missing", () => {
    const rects = { c: { x: 8, y: 9, w: 250, h: 200 } };
    const grid = { ...GRID, layout: { kind: "free" as const, rects } };
    expect(computePanelRectMap(grid, PANELS, 800, 600)).toEqual(rects);
  });
});

describe("rotatedImageDims", () => {
  it("0° leaves dims unchanged", () => {
    expect(rotatedImageDims(100, 50, 0)).toEqual({ w: 100, h: 50 });
  });
  it("90° swaps", () => {
    expect(rotatedImageDims(100, 50, 90)).toEqual({ w: 50, h: 100 });
  });
  it("180° leaves dims unchanged", () => {
    expect(rotatedImageDims(100, 50, 180)).toEqual({ w: 100, h: 50 });
  });
  it("270° swaps", () => {
    expect(rotatedImageDims(100, 50, 270)).toEqual({ w: 50, h: 100 });
  });
});

describe("baseScale", () => {
  it("Contain on a wide image in a square panel uses the height ratio", () => {
    // panel 100x100, image 200x100 → contain = min(100/200, 100/100) = 0.5
    expect(baseScale(100, 100, 200, 100, "contain")).toBe(0.5);
  });
  it("Cover on a wide image in a square panel uses the width ratio (=1)", () => {
    // panel 100x100, image 200x100 → cover = max(100/200, 100/100) = 1
    expect(baseScale(100, 100, 200, 100, "cover")).toBe(1);
  });
  it("Stretch returns {sx, sy}", () => {
    expect(baseScale(100, 50, 200, 100, "stretch")).toEqual({
      sx: 0.5,
      sy: 0.5,
    });
  });
});

describe("placedScale", () => {
  it.each<[FitMode, { sx: number; sy: number }]>([
    ["contain", { sx: 1.5, sy: 1.5 }],
    ["cover", { sx: 3, sy: 3 }],
    // The zoom is ignored.
    ["stretch", { sx: 0.5, sy: 1 }],
  ])("%s at zoom 3", (fit, scale) => {
    const t = { ...DEFAULT_TRANSFORM, fit, zoom: 3 };
    expect(placedScale(200, 200, 400, 200, t)).toEqual(scale);
  });
});

const IMG_W = 400;
const IMG_H = 200;

describe("sourceToFigure", () => {
  // The center is (200, 150). Contain draws the image at half its size.
  const RECT = { x: 100, y: 50, w: 200, h: 200 };

  it.each<[string, Partial<PanelTransform>, [number, number]]>([
    ["as it is", {}, [100, 100]],
    ["rotated 90°", { rotation: 90 }, [250, 50]],
    ["rotated 180°", { rotation: 180 }, [300, 200]],
    ["rotated 270°", { rotation: 270 }, [150, 250]],
    ["flipped H", { flipH: true }, [300, 100]],
    ["flipped V", { flipV: true }, [100, 200]],
    ["flipped H, then rotated", { flipH: true, rotation: 90 }, [250, 250]],
    ["zoomed, then panned", { zoom: 2, panX: 10, panY: -5 }, [10, 45]],
    ["Fill, past the panel", { fit: "cover" }, [0, 50]],
    ["Stretch", { fit: "stretch" }, [100, 50]],
    ["Stretch, rotated", { fit: "stretch", rotation: 90 }, [300, 50]],
    [
      "cropped to its right half",
      { crop: { x: 0.5, y: 0, w: 0.5, h: 1 } },
      [-100, 50],
    ],
  ])("puts the image's top left corner: %s", (_name, more, [x, y]) => {
    const t = { ...DEFAULT_TRANSFORM, ...more };
    const { fx, fy } = sourceToFigure(RECT, t, IMG_W, IMG_H, 0, 0);
    expect(fx).toBeCloseTo(x, 6);
    expect(fy).toBeCloseTo(y, 6);
  });
});

describe("figureToSource", () => {
  const FITS: FitMode[] = ["contain", "cover", "stretch"];
  const ROTATIONS: Rotation[] = [0, 90, 180, 270];
  const CROP = { x: 0.3, y: 0.2, w: 0.5, h: 0.6 };
  const RECTS = computePanelRectMap(
    { ...GRID, layout: UNEVEN },
    [panel("a", 0, 0), panel("b", 0, 1), panel("c", 1, 0), panel("d", 1, 1)],
    800,
    600,
  );

  it.each(FITS.flatMap((fit) => ROTATIONS.map((r) => [fit, r] as const)))(
    "undoes sourceToFigure: %s, rotated %i°, for each flip and crop",
    (fit, rotation) => {
      for (const rect of Object.values(RECTS)) {
        for (const flipH of [false, true]) {
          for (const flipV of [false, true]) {
            for (const crop of [undefined, CROP]) {
              const t: PanelTransform = {
                ...{ fit, rotation, flipH, flipV },
                ...{ zoom: 1.7, panX: 20, panY: -9 },
                ...(crop && { crop }),
              };
              const at = sourceToFigure(rect, t, IMG_W, IMG_H, 150, 130);
              const back = figureToSource(rect, t, IMG_W, IMG_H, at.fx, at.fy);
              expect(back?.sx).toBeCloseTo(150, 6);
              expect(back?.sy).toBeCloseTo(130, 6);
            }
          }
        }
      }
    },
  );

  it("is null on a part of the image that is cropped away", () => {
    const rect = { x: 100, y: 50, w: 200, h: 200 };
    const crop = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
    const t = { ...DEFAULT_TRANSFORM, crop };
    // The slice is drawn at 100–300 × 100–200.
    expect(figureToSource(rect, t, IMG_W, IMG_H, 200, 110)).toEqual({
      sx: 200,
      sy: 60,
    });
    expect(figureToSource(rect, t, IMG_W, IMG_H, 200, 90)).toBeNull();
  });

  it("is null in a panel without a size", () => {
    const rect = { x: 100, y: 50, w: 0, h: 200 };
    const t = DEFAULT_TRANSFORM;
    expect(figureToSource(rect, t, IMG_W, IMG_H, 100, 150)).toBeNull();
  });
});
