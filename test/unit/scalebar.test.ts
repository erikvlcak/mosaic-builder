import { describe, it, expect } from "vitest";
import {
  fittingLength,
  isBarTooLong,
  placeScaleBar,
  scaleBarFigurePx,
  scaleBarRect,
  visibleImageDims,
  withUnit,
} from "../../src/renderer/render/scalebar";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import type { Calibration } from "../../src/renderer/model/pool";
import type { PanelTransform } from "../../src/renderer/model/panels";
import type { ScaleBarAnnotation } from "../../src/renderer/model/annotations";
import {
  DEFAULT_GLOBAL_STYLE,
  type Corner,
} from "../../src/renderer/model/global-style";

// 100x100 panel, 100x100 image → Contain baseScale = 1.0; with zoom=1, S=1.
const T: PanelTransform = { ...DEFAULT_TRANSFORM };
const PANEL_W = 100;
const PANEL_H = 100;
const IMG_W = 100;
const IMG_H = 100;

const CAL_UM: Calibration = {
  unit: "um",
  pixelsPerUnit: 6.45,
  source: "manual",
};
const CAL_MM: Calibration = {
  unit: "mm",
  pixelsPerUnit: 6450,
  source: "manual",
}; // 6450 src px / mm == 6.45 src px / µm
const CAL_PX: Calibration = { unit: "px", pixelsPerUnit: 1, source: "manual" };

describe("visibleImageDims", () => {
  it("is the whole image without a crop, and the crop's share of each axis with one", () => {
    const image = { width: 800, height: 600 };
    expect(visibleImageDims(image, undefined)).toEqual({ w: 800, h: 600 });
    expect(
      visibleImageDims(image, { x: 0.1, y: 0.2, w: 0.5, h: 0.25 }),
    ).toEqual({ w: 400, h: 150 });
  });
});

describe("scaleBarFigurePx", () => {
  it("µm calibration 6.45 px/µm, 50 µm at S=1 → 322.5", () => {
    const px = scaleBarFigurePx(
      50,
      "um",
      CAL_UM,
      T,
      PANEL_W,
      PANEL_H,
      IMG_W,
      IMG_H,
    );
    expect(px).toBeCloseTo(322.5, 6);
  });

  it("Same with zoom=2 → 645", () => {
    const t: PanelTransform = { ...T, zoom: 2 };
    const px = scaleBarFigurePx(
      50,
      "um",
      CAL_UM,
      t,
      PANEL_W,
      PANEL_H,
      IMG_W,
      IMG_H,
    );
    expect(px).toBeCloseTo(645, 6);
  });

  it("mm length unit with µm calibration: 1 mm = 1000× the 1 µm result", () => {
    const oneUm = scaleBarFigurePx(
      1,
      "um",
      CAL_UM,
      T,
      PANEL_W,
      PANEL_H,
      IMG_W,
      IMG_H,
    );
    const oneMm = scaleBarFigurePx(
      1,
      "mm",
      CAL_UM,
      T,
      PANEL_W,
      PANEL_H,
      IMG_W,
      IMG_H,
    );
    expect(oneMm).toBeCloseTo(oneUm * 1000, 6);
  });

  it("mm calibration with mm length: 1 mm at 6450 src-px/mm and S=1 → 6450", () => {
    const px = scaleBarFigurePx(
      1,
      "mm",
      CAL_MM,
      T,
      PANEL_W,
      PANEL_H,
      IMG_W,
      IMG_H,
    );
    expect(px).toBeCloseTo(6450, 6);
  });

  it("px length ignores calibration; lengthValue=100 at S=0.5 → 50", () => {
    const px = scaleBarFigurePx(100, "px", undefined, T, 100, 100, 200, 100);
    expect(px).toBeCloseTo(50, 6);
  });

  it("missing calibration with µm length → 0", () => {
    expect(
      scaleBarFigurePx(50, "um", undefined, T, PANEL_W, PANEL_H, IMG_W, IMG_H),
    ).toBe(0);
  });

  it("calibration unit='px' with µm length → 0 (undefined absolute conversion)", () => {
    expect(
      scaleBarFigurePx(50, "um", CAL_PX, T, PANEL_W, PANEL_H, IMG_W, IMG_H),
    ).toBe(0);
  });

  it.each([
    ["a wide panel", 0, 300, 100, 3],
    ["a narrow panel", 0, 100, 300, 1],
    ["a turned image", 90, 300, 100, 1.5],
  ] as const)(
    "with Stretch it goes by the horizontal scale, in %s",
    (_where, rotation, panelW, panelH, scale) => {
      const t: PanelTransform = { ...T, fit: "stretch", rotation };
      const px = scaleBarFigurePx(
        50,
        "um",
        CAL_UM,
        t,
        panelW,
        panelH,
        100,
        rotation === 90 ? 200 : 100,
      );
      expect(px).toBeCloseTo(50 * 6.45 * scale, 6);
    },
  );

  it("Rotated 90° image swaps base-scale dims; S recomputes accordingly", () => {
    // Image 200x100 rotated 90° → rotDims 100x200 in a 100x100 panel.
    // Contain baseScale = min(100/100, 100/200) = 0.5. zoom=1 → S=0.5.
    const t: PanelTransform = { ...T, rotation: 90 };
    const px = scaleBarFigurePx(50, "um", CAL_UM, t, 100, 100, 200, 100);
    expect(px).toBeCloseTo(50 * 6.45 * 0.5, 6); // 161.25
  });

  it("Negative or non-finite inputs return 0", () => {
    expect(
      scaleBarFigurePx(NaN, "um", CAL_UM, T, PANEL_W, PANEL_H, IMG_W, IMG_H),
    ).toBe(0);
    expect(
      scaleBarFigurePx(-50, "um", CAL_UM, T, PANEL_W, PANEL_H, IMG_W, IMG_H),
    ).toBe(0);
    expect(
      scaleBarFigurePx(50, "um", CAL_UM, T, PANEL_W, PANEL_H, 0, IMG_H),
    ).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Integration smoke test: wire `scaleBarFigurePx` + `scaleBarRect` together
// against a tiny DrawCtx recorder to catch regressions where one of the two
// stops being called with the right inputs.
// ---------------------------------------------------------------------------
describe("scaleBar integration: figurePx + rect → DrawCtx", () => {
  it("composes math + geometry into a single fillRect on a fake DrawCtx", () => {
    const calls: { op: string; args: unknown[] }[] = [];
    const ctx = {
      fillRect(x: number, y: number, w: number, h: number) {
        calls.push({ op: "fillRect", args: [x, y, w, h] });
      },
    };

    const panelRect = { x: 0, y: 0, w: 100, h: 100 };
    const barLength = scaleBarFigurePx(
      50,
      "um",
      CAL_UM,
      T,
      panelRect.w,
      panelRect.h,
      IMG_W,
      IMG_H,
    );
    const rect = scaleBarRect("br", 10, panelRect, barLength, 4);
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

    expect(calls).toHaveLength(1);
    const [x, y, w, h] = calls[0]?.args as [number, number, number, number];
    // barLength = 50 * 6.45 * 1 = 322.5
    expect(w).toBeCloseTo(322.5, 6);
    // br corner: x + w should equal panelW - padding = 90; bottom edge = 90.
    expect(x + w).toBeCloseTo(90, 6);
    expect(y + h).toBeCloseTo(90, 6);
  });
});

describe("scaleBarRect", () => {
  it("br corner — plan example: rect = {210, 186, 80, 4}", () => {
    const rect = scaleBarRect("br", 10, { x: 0, y: 0, w: 300, h: 200 }, 80, 4);
    expect(rect).toEqual({ x: 210, y: 186, w: 80, h: 4 });
    // Bar's bottom-edge endpoints (per plan note):
    expect(rect.x).toBe(210);
    expect(rect.x + rect.w).toBe(290);
    expect(rect.y + rect.h).toBe(190);
  });

  it("tl corner — bar starts at top-left padding", () => {
    const rect = scaleBarRect("tl", 10, { x: 0, y: 0, w: 300, h: 200 }, 80, 4);
    expect(rect).toEqual({ x: 10, y: 10, w: 80, h: 4 });
  });

  it("tr corner — bar ends at top-right padding", () => {
    const rect = scaleBarRect("tr", 10, { x: 0, y: 0, w: 300, h: 200 }, 80, 4);
    expect(rect).toEqual({ x: 210, y: 10, w: 80, h: 4 });
  });

  it("bl corner — bar starts at bottom-left padding", () => {
    const rect = scaleBarRect("bl", 10, { x: 0, y: 0, w: 300, h: 200 }, 80, 4);
    expect(rect).toEqual({ x: 10, y: 186, w: 80, h: 4 });
  });

  it("respects panelRect offset (non-zero x/y)", () => {
    const rect = scaleBarRect(
      "br",
      10,
      { x: 100, y: 50, w: 300, h: 200 },
      80,
      4,
    );
    // endX = 100 + 300 - 10 = 390; startX = 310. endY = 50 + 200 - 10 = 240; y = 236.
    expect(rect).toEqual({ x: 310, y: 236, w: 80, h: 4 });
  });
});

describe("placeScaleBar", () => {
  const BAR: ScaleBarAnnotation = {
    id: "bar",
    kind: "scalebar",
    z: 1,
    panelId: "p1",
    lengthValue: 50,
    lengthUnit: "um",
  };
  const IMAGE = {
    id: "img",
    filename: "a.png",
    filePath: "/a.png",
    mime: "image/png" as const,
    width: 300,
    height: 200,
    bitDepth: 8 as const,
    calibration: { unit: "um", pixelsPerUnit: 2, source: "manual" } as const,
  };
  const PANEL = { x: 100, y: 50, w: 300, h: 200 };
  const STYLE = {
    ...DEFAULT_GLOBAL_STYLE.scalebar,
    paddingPx: 10,
    thicknessPx: 4,
    sizePt: 12,
  };

  const measure = (text: string) => text.length * 6;

  // The label's y is its baseline: a quarter of 12 px for the tail of the µ
  // and 2 px more above the bar, or a line of 12 px
  // and 2 px more below it, so that it stays inside the panel.
  it.each([
    ["br", { x: 290, y: 236, w: 100, h: 4 }, { x: 340, y: 231 }],
    ["bl", { x: 110, y: 236, w: 100, h: 4 }, { x: 160, y: 231 }],
    ["tr", { x: 290, y: 60, w: 100, h: 4 }, { x: 340, y: 78 }],
    ["tl", { x: 110, y: 60, w: 100, h: 4 }, { x: 160, y: 78 }],
  ] as const)(
    "puts the bar and its label in the %s corner",
    (corner, rect, label) => {
      const placed = {
        rect,
        label: { text: "50 µm", ...label },
      };
      const other: Corner = corner === "br" ? "tl" : "br";
      const own = { ...BAR, cornerOverride: corner };
      expect(
        placeScaleBar(
          own,
          { ...STYLE, corner: other },
          PANEL,
          T,
          IMAGE,
          measure,
        ),
      ).toEqual(placed);
      expect(
        placeScaleBar(BAR, { ...STYLE, corner }, PANEL, T, IMAGE, measure),
      ).toEqual(placed);
    },
  );

  it("has no label when labels are off", () => {
    const style = { ...STYLE, showLabel: false };
    expect(
      placeScaleBar(BAR, style, PANEL, T, IMAGE, measure)?.label,
    ).toBeNull();
  });

  it("is nothing when there is no length to draw", () => {
    const { calibration: _, ...uncalibrated } = IMAGE;
    expect(
      placeScaleBar(BAR, STYLE, PANEL, T, uncalibrated, measure),
    ).toBeNull();
    const empty = { ...BAR, lengthValue: 0 };
    expect(placeScaleBar(empty, STYLE, PANEL, T, IMAGE, measure)).toBeNull();
  });

  it.each([
    ["narrower than its panel", { width: 100, height: 200 }, {}, 290, 236],
    ["lower than its panel", { width: 300, height: 100 }, {}, 390, 186],
    [
      "that is turned",
      { width: 200, height: 100 },
      { rotation: 90 as const },
      290,
      236,
    ],
    [
      "that is cropped",
      { width: 300, height: 200 },
      { crop: { x: 0, y: 0, w: 1 / 3, h: 1 } },
      290,
      236,
    ],
    [
      "that was moved",
      { width: 300, height: 200 },
      { panX: -50, panY: -20 },
      340,
      216,
    ],
    [
      "that is larger than its panel",
      { width: 300, height: 200 },
      { zoom: 2 },
      390,
      236,
    ],
  ])("lies on a picture %s", (_which, size, more, right, y) => {
    const t = { ...T, ...more };
    const bar = { ...BAR, lengthValue: 10 };
    const placed = placeScaleBar(
      bar,
      STYLE,
      PANEL,
      t,
      { ...IMAGE, ...size },
      measure,
    )!;
    expect(placed.rect.x + placed.rect.w).toBeCloseTo(right, 6);
    expect(placed.rect.y).toBeCloseTo(y, 6);
  });

  it("is nothing when none of the picture is in the panel", () => {
    const t = { ...T, panX: 400 };
    expect(placeScaleBar(BAR, STYLE, PANEL, t, IMAGE, measure)).toBeNull();
  });

  it.each([
    [140, false],
    [150, false],
    [151, true],
  ])("%i µm on a picture of 150 µm is too long: %s", (lengthValue, tooLong) => {
    const bar = { ...BAR, lengthValue };
    expect(isBarTooLong(bar, PANEL, T, IMAGE)).toBe(tooLong);
    // One that just fits gives up its padding.
    const { rect } = placeScaleBar(bar, STYLE, PANEL, T, IMAGE, measure)!;
    expect(rect.x >= PANEL.x && rect.x + rect.w <= PANEL.x + PANEL.w).toBe(
      !tooLong,
    );
  });

  it("no bar is too long that isn't drawn", () => {
    const bar = { ...BAR, lengthValue: 1000 };
    const { calibration: _, ...unscaled } = IMAGE;
    expect(isBarTooLong(bar, PANEL, T, unscaled)).toBe(false);
    expect(isBarTooLong(bar, PANEL, { ...T, panX: 400 }, IMAGE)).toBe(false);
  });

  it.each([
    ["br", 386],
    ["tl", 114],
  ] as const)(
    "keeps the label of a short bar in the picture, %s",
    (corner, x) => {
      const bar = { ...BAR, lengthValue: 1, cornerOverride: corner };
      const label = placeScaleBar(bar, STYLE, PANEL, T, IMAGE, measure)!.label!;
      // Half of its 24 px, and 2 px to the edge of the picture.
      expect(label.x).toBe(x);
    },
  );
});

describe("fittingLength", () => {
  const PANEL = { x: 0, y: 0, w: 300, h: 200 };
  const wide = (um: number) =>
    ({
      width: 300,
      height: 200,
      calibration: { unit: "um", pixelsPerUnit: 300 / um, source: "manual" },
    }) as const;

  it.each([
    [40, 10, "um"],
    [85, 20, "um"],
    [200, 50, "um"],
    [1000, 200, "um"],
    [5000, 1, "mm"],
    [0.9, 0.2, "um"],
  ])("on a picture of %d µm it is %d %s", (um, lengthValue, lengthUnit) => {
    expect(fittingLength(PANEL, T, wide(um), "um")).toEqual({
      lengthValue,
      lengthUnit,
    });
  });

  it("is in the pixels of the original when they are asked for", () => {
    const image = { width: 3000, height: 2000 };
    expect(fittingLength(PANEL, T, image, "px")).toEqual({
      lengthValue: 1000,
      lengthUnit: "px",
    });
  });

  it("is null without a scale", () => {
    expect(fittingLength(PANEL, T, { width: 3, height: 2 }, "um")).toBeNull();
  });
});

describe("withUnit", () => {
  it.each([
    [100, "um", "mm", 0.1],
    [0.07, "mm", "um", 70],
    [100, "um", "um", 100],
    // A px has no fixed length.
    [100, "um", "px", 100],
    [100, "px", "mm", 100],
  ] as const)(
    "%d %s in %s is %d",
    (lengthValue, from, lengthUnit, expected) => {
      expect(withUnit({ lengthValue, lengthUnit: from }, lengthUnit)).toEqual({
        lengthValue: expected,
        lengthUnit,
      });
    },
  );
});
