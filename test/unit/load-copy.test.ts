import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { loadCopy } from "../../src/renderer/image/load-copy";
import type {
  ImageHeader,
  MosaicApi,
  WorkingCopyResult,
} from "../../src/preload/api";

const makeBitmap =
  vi.fn<(source: ImageData, options?: unknown) => Promise<ImageBitmap>>();

function answer(load: MosaicApi["loadWorkingCopy"] | undefined) {
  vi.stubGlobal("window", { api: { loadWorkingCopy: load } });
}

const HEADER: ImageHeader = {
  width: 10,
  height: 20,
  bitDepth: 8,
  pages: 1,
  stamp: { bytes: 1, mtimeMs: 1 },
};

const copy: WorkingCopyResult = {
  ok: true,
  copy: {
    width: 1,
    height: 2,
    rgba: new Uint8Array(8),
    header: HEADER,
  },
};

beforeEach(() => {
  makeBitmap.mockReset();
  vi.stubGlobal("createImageBitmap", makeBitmap);
  // Like the browser's: the pixels must fill the picture exactly.
  vi.stubGlobal(
    "ImageData",
    class {
      constructor(
        readonly data: Uint8ClampedArray,
        readonly width: number,
        readonly height: number,
      ) {
        if (data.length !== width * height * 4) throw new Error("wrong size");
      }
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("loadCopy", () => {
  it("makes the bitmap from exactly the copy's bytes, also inside a larger buffer", async () => {
    const larger = new Uint8Array([9, 9, 9, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const load = vi.fn<MosaicApi["loadWorkingCopy"]>(() =>
      Promise.resolve({
        ok: true,
        copy: {
          width: 1,
          height: 2,
          rgba: larger.subarray(3, 11),
          header: HEADER,
        },
      }),
    );
    answer(load);
    const bitmap = {} as ImageBitmap;
    makeBitmap.mockResolvedValue(bitmap);

    const result = await loadCopy("/x/a.tif", "image/tiff");

    expect(result).toEqual({
      ok: true,
      bitmap,
      header: HEADER,
    });
    expect(load).toHaveBeenCalledWith("/x/a.tif", "image/tiff");
    const source = makeBitmap.mock.calls[0]![0];
    expect([source.width, source.height]).toEqual([1, 2]);
    expect([...source.data]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it.each(["missing", "unreadable"] as const)(
    "passes on that the image is %s",
    async (reason) => {
      answer(() => Promise.resolve({ ok: false, reason, message: "why" }));
      expect(await loadCopy("/x/a.png", "image/png")).toEqual({
        ok: false,
        reason,
        message: "why",
      });
    },
  );

  it.each<[string, MosaicApi["loadWorkingCopy"] | undefined]>([
    ["the call is rejected", () => Promise.reject(new Error("gone"))],
    ["there is no such call", undefined],
    [
      "the bytes don't fill the picture",
      () =>
        Promise.resolve({
          ok: true,
          copy: {
            width: 2,
            height: 2,
            rgba: new Uint8Array(8),
            header: HEADER,
          },
        }),
    ],
    ["the bitmap can't be made", () => Promise.resolve(copy)],
  ])("calls the image unreadable when %s", async (_case, load) => {
    answer(load);
    makeBitmap.mockRejectedValue(new Error("no memory"));
    expect(await loadCopy("/x/a.png", "image/png")).toEqual({
      ok: false,
      reason: "unreadable",
      message: "its picture could not be made",
    });
  });
});
