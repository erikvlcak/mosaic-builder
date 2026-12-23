import { describe, it, expect } from "vitest";
import {
  fullExportSize,
  limitedExportSize,
  tiffBytes,
} from "../../src/renderer/model/export-size";

const size = (width: number, height: number) => ({ width, height });

describe("export sizes", () => {
  it("keeps a figure within the limits at its full size", () => {
    expect(limitedExportSize(800, 600, 4)).toEqual({
      ...size(3200, 2400),
      scale: 4,
    });
  });

  it("scales a larger figure down to 268 million pixels in its proportions", () => {
    // 4:3, so the height is √(268,000,000 / (4/3)) = 14,177.4.
    const limited = limitedExportSize(800, 600, 100 / 3);
    expect(limited).toMatchObject(size(18903, 14177));
    expect(limited.scale).toBeCloseTo(18903.26 / 800, 4);
    expect(fullExportSize(800, 600, 100 / 3)).toMatchObject(size(26667, 20000));
  });

  it("scales a side over 65,500 px down, also in a figure of few pixels", () => {
    expect(limitedExportSize(7000, 100, 10)).toMatchObject(size(65500, 935));
    expect(limitedExportSize(100, 7000, 10)).toMatchObject(size(935, 65500));
  });

  it("counts three channels of one or two bytes for a TIFF", () => {
    expect(tiffBytes(size(26667, 20000), 8)).toBe(1_600_020_000);
    expect(tiffBytes(size(26667, 20000), 16)).toBe(3_200_040_000);
  });
});
