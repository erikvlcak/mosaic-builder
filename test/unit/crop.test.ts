import { describe, expect, it } from "vitest";
import {
  cropAsShown,
  cropInSource,
  cropToRatio,
  resizeCrop,
} from "../../src/renderer/model/crop";
import {
  DEFAULT_TRANSFORM,
  type PanelCrop,
  type PanelTransform,
} from "../../src/renderer/model/panels";
import { sourceToFigure } from "../../src/renderer/render/coords";

const FULL: PanelCrop = { x: 0, y: 0, w: 1, h: 1 };

function expectCrop(got: PanelCrop, want: PanelCrop): void {
  for (const side of ["x", "y", "w", "h"] as const) {
    expect(got[side], side).toBeCloseTo(want[side], 9);
  }
}

describe("a crop as its panel shows it", () => {
  const crop = { x: 0.1, y: 0.2, w: 0.3, h: 0.6 };
  const turns = ([0, 90, 180, 270] as const).flatMap((rotation) =>
    [false, true].flatMap((flipH) =>
      [false, true].map((flipV) => ({ rotation, flipH, flipV })),
    ),
  );

  it.each(turns)("lies where the figure draws it: %o", (turn) => {
    const t: PanelTransform = { ...DEFAULT_TRANSFORM, ...turn };
    // Stretched over a panel of 1 × 1, a spot's place is its share of it.
    const at = (u: number, v: number) =>
      sourceToFigure(
        { x: 0, y: 0, w: 1, h: 1 },
        { ...t, fit: "stretch" },
        800,
        600,
        u * 800,
        v * 600,
      );
    const a = at(crop.x, crop.y);
    const b = at(crop.x + crop.w, crop.y + crop.h);
    const shown = cropAsShown(crop, t);
    expectCrop(shown, {
      x: Math.min(a.fx, b.fx),
      y: Math.min(a.fy, b.fy),
      w: Math.abs(a.fx - b.fx),
      h: Math.abs(a.fy - b.fy),
    });
    expectCrop(cropInSource(shown, t), crop);
    expect(cropInSource(FULL, t)).toEqual(FULL);
  });
});

describe("cropToRatio", () => {
  // 800 × 600: a square is 0.75 as wide as high in shares of the picture.
  it.each([
    [600 / 800, { x: 0.125, y: 0, w: 0.75, h: 1 }],
    [1, FULL],
    [16 / 9 / (800 / 600), { x: 0, y: 0.125, w: 1, h: 0.75 }],
  ])("takes the most of the picture at %d", (ratio, want) => {
    expectCrop(cropToRatio(FULL, ratio), want);
  });
});

describe("resizeCrop", () => {
  const half = { x: 0, y: 0.4, w: 0.5, h: 0.5 };

  it("stops at the picture's edge with the ratio kept", () => {
    const got = resizeCrop(half, "se", { dx: 0.5, dy: 0, ratio: 1 });
    expectCrop(got, { x: 0, y: 0.4, w: 0.6, h: 0.6 });
  });

  it("keeps the corner across from the handle in place", () => {
    const start = { x: 0, y: 0, w: 0.5, h: 0.5 };
    const got = resizeCrop(start, "ne", { dx: 0.5, dy: 0, ratio: 1 });
    expectCrop(got, start);
  });

  it("grows to both sides from an edge, as far as the nearer one allows", () => {
    const start = { x: 0.1, y: 0.4, w: 0.2, h: 0.2 };
    const got = resizeCrop(start, "s", { dx: 0, dy: 0.4, ratio: 1 });
    expectCrop(got, { x: 0, y: 0.4, w: 0.4, h: 0.4 });
  });

  it("moves only its own sides without a ratio", () => {
    const got = resizeCrop(half, "ne", { dx: 0.2, dy: -0.9, ratio: null });
    expectCrop(got, { x: 0, y: 0, w: 0.7, h: 0.9 });
  });

  it("never turns over", () => {
    for (const ratio of [null, 0.5, 2]) {
      const got = resizeCrop(half, "nw", { dx: 2, dy: 2, ratio });
      expect(got.w).toBeGreaterThan(0);
      expect(got.h).toBeGreaterThan(0);
      expect(got.x + got.w).toBeCloseTo(0.5, 9);
      expect(got.y + got.h).toBeCloseTo(0.9, 9);
    }
  });
});
