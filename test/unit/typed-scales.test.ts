import { describe, expect, it } from "vitest";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import {
  NO_TYPED_SCALES,
  rememberScales,
  typedScaleFor,
} from "../../src/renderer/model/typed-scales";
import { image } from "../helpers/figures";

const typed = (id: string, pixelsPerUnit: number): ImagePoolItem => ({
  ...image(id),
  calibration: { unit: "um", pixelsPerUnit, source: "manual" },
});

describe("the typed scales of a tab", () => {
  it("stay after the file has left the project", () => {
    const known = rememberScales(NO_TYPED_SCALES, [typed("a", 5)]);
    const after = rememberScales(known, [image("b")]);
    expect(after).toBe(known);
    expect(typedScaleFor(after, image("a"))?.pixelsPerUnit).toBe(5);
    expect(typedScaleFor(after, image("b"))).toBeUndefined();
  });

  it("go when the scale is taken back while the file is there", () => {
    const known = rememberScales(NO_TYPED_SCALES, [typed("a", 5)]);
    const after = rememberScales(known, [image("a")]);
    expect(typedScaleFor(after, image("a"))).toBeUndefined();
  });

  it("don't count for a file that has another size by now", () => {
    const known = rememberScales(NO_TYPED_SCALES, [typed("a", 5)]);
    expect(typedScaleFor(known, { ...image("a"), width: 1 })).toBeUndefined();
  });

  it("leave out one that is yet to be checked", () => {
    const marked: ImagePoolItem = {
      ...image("a"),
      calibration: { ...typed("a", 5).calibration!, needsCheck: true },
    };
    const known = rememberScales(NO_TYPED_SCALES, [typed("a", 5)]);
    const after = rememberScales(known, [marked]);
    expect(typedScaleFor(after, image("a"))).toBeUndefined();
  });

  it("go by the file, in any spelling of its path", () => {
    const item = { ...typed("a", 5), filePath: "/x/Zl\u00e1.tif" };
    const again = { ...image("b"), filePath: "/x/Zla\u0301.tif" };
    const known = rememberScales(NO_TYPED_SCALES, [item]);
    expect(typedScaleFor(known, again)?.pixelsPerUnit).toBe(5);
  });

  it("go by the file, also through a link to it", () => {
    const known = rememberScales(NO_TYPED_SCALES, [typed("a", 5)]);
    const link = {
      ...image("b"),
      filePath: "/x/link.png",
      realPath: image("a").filePath,
    };
    expect(typedScaleFor(known, link)?.pixelsPerUnit).toBe(5);
  });

  it("leave out a scale that comes with the file", () => {
    const item: ImagePoolItem = {
      ...image("a"),
      calibration: { unit: "um", pixelsPerUnit: 5, source: "tiff-meta" },
    };
    expect(rememberScales(NO_TYPED_SCALES, [item])).toBe(NO_TYPED_SCALES);
  });
});
