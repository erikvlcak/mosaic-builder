import { describe, expect, it } from "vitest";
import { fullExportSize } from "../../src/renderer/model/export-size";
import {
  DEFAULT_TRANSFORM,
  type Rotation,
} from "../../src/renderer/model/panels";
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

function placed(item: ImagePoolItem, rotation: Rotation = 0) {
  const transform = { ...DEFAULT_TRANSFORM, rotation };
  return {
    kind: "image",
    row: 0,
    col: 0,
    imageId: item.id,
    transform,
  } as const;
}

const poolOf = (...items: ImagePoolItem[]) =>
  new Map(items.map((item) => [item.id, item]));

/** The size of a picture in the first panel of the exported file. */
function exportedSize(
  item: ImagePoolItem,
  g: Figure["grid"],
  rotation: Rotation = 0,
) {
  const panels = [placed(item, rotation)];
  const figure: Figure = {
    canvas: CANVAS,
    grid: g,
    panels,
    annotations: [],
    globalStyle: DEFAULT_GLOBAL_STYLE,
  };
  const scale = computeExportScale(panels, poolOf(item), g, CANVAS);
  const size = fullExportSize(CANVAS.widthPx, CANVAS.heightPx, scale);
  const [panel] = exportLayout(figure, poolOf(item), size).panels;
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

  it.each([90, 270] as const)(
    "exports a picture turned by %i° at its original size",
    (rotation) => {
      const { width, height } = exportedSize(
        img(4000, 3000),
        grid(2, 2),
        rotation,
      );
      expect(width).toBeCloseTo(3000, 6);
      expect(height).toBeCloseTo(4000, 6);
    },
  );

  it("ignores an image that is only in the tray", () => {
    const small = img(100, 100);
    const pool = poolOf(small, img(4000, 3000));
    expect(computeExportScale([placed(small)], pool, grid(1, 1), CANVAS)).toBe(
      1,
    );
  });

  it("follows the largest side of each axis across the images", () => {
    const g = grid(1, 1, 0);
    const wide = img(4000, 100);
    const tall = img(100, 6000);
    expect(
      computeExportScale(
        [placed(wide), placed(tall)],
        poolOf(wide, tall),
        g,
        CANVAS,
      ),
    ).toBe(10);
  });

  it("never goes below the figure's own size", () => {
    const small = img(100, 100);
    expect(computeExportScale([], poolOf(), grid(2, 2), CANVAS)).toBe(1);
    expect(
      computeExportScale([placed(small)], poolOf(small), grid(2, 2), CANVAS),
    ).toBe(1);
  });

  it("stays finite when the gutters leave no room for the panels", () => {
    const item = img(500, 500);
    const scale = computeExportScale(
      [placed(item)],
      poolOf(item),
      grid(10, 10, 80),
      CANVAS,
    );
    expect(Number.isFinite(scale)).toBe(true);
    expect(scale).toBeGreaterThanOrEqual(1);
  });
});
