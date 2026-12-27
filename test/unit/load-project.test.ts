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

const STAMP = { bytes: 1, mtimeMs: 1 };
const SAME = { width: 200, height: 100, bitDepth: 8, pages: 1 } as const;

const FOUND: ResolvedImageDto = {
  imageId: "a",
  filePath: "/new/cells.tif",
  mime: "image/tiff",
};

function open(images: ResolvedImageDto[], saved = SAVED) {
  const { state, notes } = projectStateFrom({
    ok: true,
    filePath: "/new/fig.mosaic",
    version: "v1",
    file: toMosaicFile({
      state: { ...initialFigureState(), pool: [saved] },
      canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
      appVersion: "0.1.0",
    }),
    images,
    missing: [],
    folders: [],
  });
  return { pool: state.pool, notes };
}

describe("projectStateFrom", () => {
  it.each([
    ["width", { width: 201, height: 100 }],
    ["height", { width: 200, height: 99 }],
  ])(
    "takes over a changed %s, and marks the typed scale, which stays (B17)",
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
        stamp: STAMP,
      };
      expect(open([{ ...FOUND, header }])).toEqual({
        pool: [
          {
            ...SAVED,
            filePath: "/new/cells.tif",
            ...size,
            bitDepth: 16,
            calibration: { ...SAVED.calibration, needsCheck: true },
            stamp: STAMP,
          },
        ],
        notes: [
          "cells.tif changed on disk since you added it. Its size in pixels is different, so check the crop and the scale you typed.",
        ],
      });
    },
  );

  it("says nothing of a file that is as it was saved", () => {
    const header = { ...SAME, stamp: STAMP };
    expect(open([{ ...FOUND, header }]).notes).toEqual([]);
  });

  it("takes the scale the file has now, unless one was typed, and says so", () => {
    const calibration = {
      unit: "um",
      pixelsPerUnit: 9,
      source: "tiff-meta",
    } as const;
    const header = { ...SAME, calibration, stamp: STAMP };
    const saved = {
      ...SAVED,
      calibration: { ...calibration, pixelsPerUnit: 2 },
    };
    const { pool, notes } = open([{ ...FOUND, header }], saved);
    expect(pool[0]?.calibration).toEqual(calibration);
    expect(notes).toEqual([
      "cells.tif changed on disk since you added it. Its scale changed with it.",
    ]);
    expect(open([{ ...FOUND, header }]).pool[0]?.calibration).toEqual(
      SAVED.calibration,
    );
  });

  it("keeps the saved size of an image whose header can't be read (B19)", () => {
    expect(open([FOUND])).toEqual({
      pool: [{ ...SAVED, filePath: "/new/cells.tif" }],
      notes: [],
    });
  });

  it("leaves an image whose file wasn't found as it was saved", () => {
    expect(open([])).toEqual({ pool: [SAVED], notes: [] });
  });
});
