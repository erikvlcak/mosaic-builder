import { describe, expect, it } from "vitest";
import {
  whatChanged,
  withFile,
  type OriginalFile,
} from "../../src/renderer/model/original-file";
import type { Calibration, ImagePoolItem } from "../../src/renderer/model/pool";

const scale = (
  pixelsPerUnit: number,
  source: Calibration["source"],
): Calibration => ({ unit: "um", pixelsPerUnit, source });

const ITEM: ImagePoolItem = {
  id: "a",
  filename: "a.tif",
  filePath: "/x/a.tif",
  mime: "image/tiff",
  width: 400,
  height: 300,
  bitDepth: 8,
  stamp: { bytes: 1, mtimeMs: 1 },
};
const FILE: OriginalFile = {
  filePath: "/x/a.tif",
  mime: "image/tiff",
  width: 400,
  height: 300,
  bitDepth: 8,
  stamp: { bytes: 2, mtimeMs: 2 },
};
const SMALLER = { ...FILE, width: 200, height: 150 };

describe("withFile", () => {
  it("gives the very image when the file is the one it describes", () => {
    const item = { ...ITEM, calibration: scale(1, "tiff-meta") };
    const same = {
      ...FILE,
      stamp: ITEM.stamp!,
      calibration: scale(1, "tiff-meta"),
    };
    expect(withFile(item, same)).toBe(item);
  });

  it("takes over everything that is read from the file", () => {
    const file = {
      ...FILE,
      filePath: "/y/b.png",
      mime: "image/png" as const,
      width: 5,
      bitDepth: 16 as const,
    };
    expect(withFile(ITEM, file)).toStrictEqual({
      id: "a",
      filename: "b.png",
      ...file,
    });
  });

  it.each([
    ["another scale", scale(2, "tiff-meta")],
    ["no scale", undefined],
  ])("lets a scale from the file follow a file with %s", (_, calibration) => {
    const item = { ...ITEM, calibration: scale(1, "tiff-meta") };
    const file = calibration === undefined ? FILE : { ...FILE, calibration };
    expect(withFile(item, file).calibration).toEqual(calibration);
  });

  it("keeps a typed scale, unmarked while the size is the same", () => {
    const item = { ...ITEM, calibration: scale(3, "manual") };
    const file = { ...FILE, calibration: scale(2, "tiff-meta") };
    expect(withFile(item, file).calibration).toEqual(scale(3, "manual"));
  });

  it("marks a typed scale when the size is another one, and keeps the mark", () => {
    const item = { ...ITEM, calibration: scale(3, "manual") };
    const marked = { ...scale(3, "manual"), needsCheck: true };
    const resized = withFile(item, SMALLER);
    expect(resized.calibration).toEqual(marked);
    const again = { ...SMALLER, stamp: { bytes: 3, mtimeMs: 3 } };
    expect(withFile(resized, again).calibration).toEqual(marked);
  });

  it("forgets the suggestion of the old file", () => {
    const item = { ...ITEM, printScale: scale(0.01, "tiff-meta") };
    expect(withFile(item, FILE)).not.toHaveProperty("printScale");
  });
});

describe("whatChanged", () => {
  const change = (calibration: Calibration | undefined, file: OriginalFile) => {
    const item = calibration === undefined ? ITEM : { ...ITEM, calibration };
    return whatChanged(item, withFile(item, file));
  };

  it("has nothing to say about the same size and scale", () => {
    expect(change(undefined, FILE)).toEqual([]);
    expect(change(scale(3, "manual"), FILE)).toEqual([]);
  });

  it("names the size, and the typed scale that depends on it", () => {
    expect(change(undefined, SMALLER)).toEqual([
      "Its size in pixels is different, so check the crop.",
    ]);
    expect(change(scale(3, "manual"), SMALLER)).toEqual([
      "Its size in pixels is different, so check the crop and the scale you typed.",
    ]);
  });

  it("names a scale that came or went with the file", () => {
    const file = { ...FILE, calibration: scale(2, "tiff-meta") };
    expect(change(scale(1, "tiff-meta"), file)).toEqual([
      "Its scale changed with it.",
    ]);
    expect(change(scale(1, "tiff-meta"), FILE)).toEqual([
      "It has no scale any more, so its scale bars are not shown.",
    ]);
    expect(change(undefined, file)).toEqual([]);
  });
});
