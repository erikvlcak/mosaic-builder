import { describe, expect, it } from "vitest";
import type { ResolvedImageDto } from "../../src/preload/api";
import { initialFigureState } from "../../src/renderer/model/figure-state";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import { toMosaicFile } from "../../src/renderer/model/serialize";
import { projectStateFrom } from "../../src/renderer/state/load-project";

const SAVED: ImagePoolItem = {
  id: "a",
  filename: "cells.tif",
  filePath: "/old/cells.tif",
  mime: "image/tiff",
  width: 200,
  height: 100,
  bitDepth: 8,
  calibration: { unit: "um", pixelsPerUnit: 2, source: "manual" },
};

const FOUND: ResolvedImageDto = {
  imageId: "a",
  filePath: "/new/cells.tif",
  mime: "image/tiff",
};

function open(images: ResolvedImageDto[]) {
  const { state, changedSize } = projectStateFrom({
    ok: true,
    filePath: "/new/fig.mosaic",
    file: toMosaicFile({
      state: { ...initialFigureState(), pool: [SAVED] },
      canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
      mosaicPath: "/old/fig.mosaic",
      appVersion: "0.1.0",
    }),
    images,
    missing: [],
  });
  return { pool: state.pool, changedSize };
}

describe("projectStateFrom", () => {
  it.each([
    ["width", { width: 201, height: 100 }],
    ["height", { width: 200, height: 99 }],
  ])(
    "takes over a changed %s, names the file and keeps the saved calibration (B17)",
    (_, size) => {
      const header = {
        ...size,
        bitDepth: 16 as const,
        pages: 1,
        calibration: {
          unit: "um" as const,
          pixelsPerUnit: 9,
          source: "tiff-meta" as const,
        },
      };
      expect(open([{ ...FOUND, header }])).toEqual({
        pool: [{ ...SAVED, filePath: "/new/cells.tif", ...size, bitDepth: 16 }],
        changedSize: ["cells.tif"],
      });
    },
  );

  it("names no file whose size is the saved one", () => {
    const header = { width: 200, height: 100, bitDepth: 8 as const, pages: 1 };
    expect(open([{ ...FOUND, header }]).changedSize).toEqual([]);
  });

  it("keeps the saved size of an image whose header can't be read (B19)", () => {
    expect(open([FOUND])).toEqual({
      pool: [{ ...SAVED, filePath: "/new/cells.tif" }],
      changedSize: [],
    });
  });

  it("leaves an image whose file wasn't found as it was saved", () => {
    expect(open([])).toEqual({ pool: [SAVED], changedSize: [] });
  });
});
