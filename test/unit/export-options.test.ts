import { describe, it, expect } from "vitest";
import {
  DEFAULT_EXPORT_SETTINGS,
  exportOptions,
  pixelLabel,
  type ExportSettings,
} from "../../src/renderer/export/export-options";
import type { ImagePoolItem } from "../../src/renderer/model/pool";

const CANVAS = { widthPx: 800, heightPx: 600 };

function image(bitDepth: 8 | 16): ImagePoolItem {
  return {
    id: `${bitDepth}`,
    filename: "a.tif",
    filePath: "/a.tif",
    mime: "image/tiff",
    width: 100,
    height: 100,
    bitDepth,
  };
}

function options(
  scale: number,
  change: Partial<ExportSettings> = {},
  placed = [image(8), image(16)],
) {
  const settings = { ...DEFAULT_EXPORT_SETTINGS, ...change };
  return exportOptions(CANVAS, placed, scale, settings);
}

describe("exportOptions", () => {
  it("exports in 8 bits by default, and in 16 only with a 16-bit image placed (B11)", () => {
    expect(options(1)).toMatchObject({ can16Bit: true, depth: 8 });
    expect(options(1, { depth: 16 }).depth).toBe(16);
    expect(options(1, { depth: 16 }, [image(8)])).toMatchObject({
      can16Bit: false,
      depth: 8,
    });
  });

  it("has one size for a figure within the limit", () => {
    const { full, limited, isLimited, tiff } = options(4, { fullTiff: true });
    expect(isLimited).toBe(false);
    expect(limited).toEqual(full);
    expect(tiff).toEqual(full);
  });

  it("writes a larger figure's TIFF at full resolution only when asked (B8)", () => {
    const scale = 100 / 3;
    expect(options(scale)).toMatchObject({
      isLimited: true,
      tiff: { width: 18903, height: 14177 },
      fullTiffBytes: 1_600_020_000,
    });
    expect(options(scale, { fullTiff: true }).tiff).toMatchObject({
      width: 26667,
      height: 20000,
    });
  });

  it("has no full resolution over 4 GB, which depends on the depth (B9)", () => {
    // 40,000 × 30,000 px.
    const wanted = { fullTiff: true };
    expect(options(50, wanted)).toMatchObject({
      canFullTiff: true,
      fullTiffBytes: 3_600_000_000,
    });
    expect(options(50, { ...wanted, depth: 16 })).toMatchObject({
      canFullTiff: false,
      fullTiffBytes: 7_200_000_000,
      tiff: { width: 18903, height: 14177 },
    });
  });
});

describe("pixelLabel", () => {
  it("groups the digits", () => {
    expect(pixelLabel({ width: 18903, height: 900 })).toBe("18,903 × 900 px");
  });
});
