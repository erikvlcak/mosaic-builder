import { describe, expect, it } from "vitest";
import { fullExportSize } from "../../src/renderer/model/export-size";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import { DEFAULT_GLOBAL_STYLE } from "../../src/renderer/model/global-style";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import type { Figure } from "../../src/renderer/model/types";
import { exportLayout } from "../../src/renderer/render/export-layout";
import { computeExportScale } from "../../src/renderer/render/export-scale";

const CANVAS = { widthPx: 800, heightPx: 600, background: "#FFFFFF" } as const;

function img(width: number, height: number): ImagePoolItem {
  return {
    id: `${width}x${height}`,
    filename: "x.png",
    filePath: "/x.png",
    mime: "image/png",
    width,
    height,
    bitDepth: 8,
  };
}

const grid = (
  rows: number,
  cols: number,
  gutterPx = 12,
  outerGutter = true,
): Figure["grid"] => ({
  rows,
  cols,
  gutterPx,
  gutterColor: "#FFFFFF",
  outerGutter,
});

/** The size of a picture in the first panel of the exported file. */
function exportedSize(item: ImagePoolItem, g: Figure["grid"]) {
  const figure: Figure = {
    canvas: CANVAS,
    grid: g,
    panels: [
      {
        kind: "image",
        row: 0,
        col: 0,
        imageId: item.id,
        transform: DEFAULT_TRANSFORM,
      },
    ],
    annotations: [],
    globalStyle: DEFAULT_GLOBAL_STYLE,
  };
  const scale = computeExportScale([item], g, CANVAS);
  const size = fullExportSize(CANVAS.widthPx, CANVAS.heightPx, scale);
  const [panel] = exportLayout(figure, new Map([[item.id, item]]), size).panels;
  if (panel?.kind !== "picture") throw new Error("no picture");
  return panel.target;
}

describe("computeExportScale", () => {
  it.each([
    ["a square picture in a 2 × 2 grid", img(10_000, 10_000), grid(2, 2)],
    ["a picture limited by the height", img(1000, 800), grid(2, 2)],
    ["a picture limited by the width", img(4000, 1000), grid(2, 3)],
    ["the widest gutters", img(3000, 2000), grid(4, 4, 40)],
    ["no gutters", img(4000, 3000), grid(1, 1, 0)],
    ["no outer gutter", img(4000, 3000), grid(2, 2, 40, false)],
  ])("exports %s at its original size", (_name, item, g) => {
    const { width, height } = exportedSize(item, g);
    expect(width).toBeCloseTo(item.width, 6);
    expect(height).toBeCloseTo(item.height, 6);
  });

  it("follows the largest side of each axis across the images", () => {
    const g = grid(1, 1, 0);
    const wide = img(4000, 100);
    const tall = img(100, 6000);
    expect(computeExportScale([wide, tall], g, CANVAS)).toBe(10);
  });

  it("never goes below the figure's own size", () => {
    expect(computeExportScale([], grid(2, 2), CANVAS)).toBe(1);
    expect(computeExportScale([img(100, 100)], grid(2, 2), CANVAS)).toBe(1);
  });

  it("stays finite when the gutters leave no room for the panels", () => {
    const scale = computeExportScale([img(500, 500)], grid(10, 10, 80), CANVAS);
    expect(Number.isFinite(scale)).toBe(true);
    expect(scale).toBeGreaterThanOrEqual(1);
  });
});
