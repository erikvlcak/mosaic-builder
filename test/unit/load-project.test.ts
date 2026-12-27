import { describe, expect, it } from "vitest";
import type { ResolvedImageDto } from "../../src/preload/api";
import type { SymbolAnnotation } from "../../src/renderer/model/annotations";
import { initialFigureState } from "../../src/renderer/model/figure-state";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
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

it("keeps a label on its spot of a picture whose file got another shape", () => {
  const blank = initialFigureState();
  const mark: SymbolAnnotation = {
    id: "mark",
    kind: "symbol",
    z: 1,
    symbolId: "arrow-filled-right",
    // At the top of the picture, which is as high as the figure.
    x: 400,
    y: 30,
    sizePx: 60,
    rotationDeg: 0,
    color: "#000000",
    strokeWidthPx: 2,
    fillMode: "filled",
    strokeStyle: "solid",
    imageId: "a",
    panelId: "p",
    anchor: { imgU: 0.5, imgV: 0.05 },
  };
  const { state } = projectStateFrom({
    ok: true,
    filePath: "/new/fig.mosaic",
    version: "v1",
    file: toMosaicFile({
      state: {
        ...blank,
        rows: 1,
        cols: 1,
        gutterPx: 0,
        layout: { kind: "uniform", colWeights: [1], rowWeights: [1] },
        pool: [{ ...SAVED, width: 600, height: 600 }],
        panels: [
          {
            id: "p",
            row: 0,
            col: 0,
            rowSpan: 1,
            colSpan: 1,
            imageId: "a",
            transform: DEFAULT_TRANSFORM,
          },
        ],
        annotations: [mark],
      },
      canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
      appVersion: "0.1.0",
    }),
    images: [
      {
        ...FOUND,
        header: {
          width: 1200,
          height: 600,
          bitDepth: 8,
          pages: 1,
          stamp: STAMP,
        },
      },
    ],
    missing: [],
    folders: [],
  });
  // Drawn from y = 100 to 500 now.
  const [moved] = state.annotations as SymbolAnnotation[];
  expect(moved!.x).toBeCloseTo(400, 6);
  expect(moved!.y).toBeCloseTo(120, 6);
});

it("keeps a moved picture in its panel when its file got another shape", () => {
  const blank = initialFigureState();
  const { state } = projectStateFrom({
    ok: true,
    filePath: "/new/fig.mosaic",
    version: "v1",
    file: toMosaicFile({
      state: {
        ...blank,
        pool: [{ ...SAVED, width: 1600, height: 400 }],
        panels: blank.panels.map((panel, i) =>
          i === 0
            ? {
                ...panel,
                imageId: "a",
                transform: { ...DEFAULT_TRANSFORM, fit: "cover", panX: -380 },
              }
            : panel,
        ),
      },
      canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
      appVersion: "0.1.0",
    }),
    images: [
      {
        ...FOUND,
        header: {
          width: 400,
          height: 400,
          bitDepth: 8,
          pages: 1,
          stamp: STAMP,
        },
      },
    ],
    missing: [],
    folders: [],
  });
  // A square covers the panel with nothing left over at its sides.
  expect(state.panels[0]!.transform!.panX).toBeCloseTo(0, 9);
});
