import { describe, expect, it } from "vitest";
import {
  chmod,
  mkdir,
  readdir,
  stat,
  symlink,
  truncate,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { deflateSync } from "node:zlib";
import sharp, { type Sharp } from "sharp";
import type { ImageMime } from "../../src/main/mime";
import type { ImageHeader, WorkingCopyDto } from "../../src/preload/api";
import {
  makePreview,
  makeWorkingCopy,
  probeImage,
} from "../../src/main/images/read-image";
import { ImageRefusedError } from "../../src/main/images/refused";
import { grayProfile, type GrayCurve } from "../helpers/gray-profile";
import { tiffBytes, type TiffBytesOptions } from "../helpers/tiff-bytes";
import { tempDir } from "../helpers/temp-dir";

const PNG = "image/png";
const JPEG = "image/jpeg";
const TIFF = "image/tiff";
const DAMAGED = "the file is damaged or its format is not supported";

const inDir = tempDir("read-image");

async function saved(name: string, content: Sharp | Uint8Array) {
  const file = inDir(name);
  // sharp's types name a generic Buffer that this @types/node lacks.
  const bytes =
    content instanceof Uint8Array
      ? content
      : ((await content.toBuffer()) as Buffer);
  await writeFile(file, bytes);
  return file;
}

function flat(width: number, height: number, background = "#ff0000"): Sharp {
  return sharp({ create: { width, height, channels: 3, background } });
}

/** Left half red, right half blue. */
function redBlue(width: number, height: number): Sharp {
  return flat(width, height).composite([
    {
      input: {
        create: { width: width / 2, height, channels: 3, background: "blue" },
      },
      left: width / 2,
      top: 0,
    },
  ]);
}

function gray16(width: number, height: number, value: number): Sharp {
  return sharp(new Uint16Array(width * height).fill(value), {
    raw: { width, height, channels: 1 },
  }).toColourspace("grey16");
}

/** sharp's TIFFs are JPEG inside by default, which holds 8 bits only. */
const LOSSLESS = { compression: "lzw" } as const;

function tiff(opts: Partial<TiffBytesOptions> = {}): Buffer {
  const { width = 4, height = 4, bitsPerSample = 8 } = opts;
  return tiffBytes({
    width,
    height,
    bitsPerSample,
    pixels: new Uint8Array(Math.ceil((width * bitsPerSample) / 8) * height),
    ...opts,
  });
}

function pixel(copy: WorkingCopyDto, x: number, y: number): number[] {
  const at = (y * copy.width + x) * 4;
  return [...copy.rgba.subarray(at, at + 4)];
}

/** JPEG moves a colour by a few steps, so name it instead of comparing it. */
function colour(copy: WorkingCopyDto, x: number, y: number): string {
  const [r = 0, g = 0, b = 0, a = 0] = pixel(copy, x, y);
  if (a !== 255 || g > 10) return `${r},${g},${b},${a}`;
  if (r > 245 && b < 10) return "red";
  if (b > 245 && r < 10) return "blue";
  return `${r},${g},${b},${a}`;
}

const NO_HEADER: ImageHeader = {
  width: 0,
  height: 0,
  bitDepth: 8,
  pages: 1,
  stamp: { bytes: 0, mtimeMs: 0 },
};

const preview = (file: string, mime: ImageMime) => makePreview(file, mime, 112);

/** A preview's own pixels, to read them as a working copy's. */
async function decoded(webp: Uint8Array): Promise<WorkingCopyDto> {
  const { format, width, height } = await sharp(webp).metadata();
  expect(format).toBe("webp");
  const rgba = (await sharp(webp).ensureAlpha().raw().toBuffer()) as Buffer;
  return { width, height, rgba, header: NO_HEADER };
}

async function refusal(promise: Promise<unknown>) {
  const err: unknown = await promise.then(
    () => "not refused",
    (e: unknown) => e,
  );
  return err instanceof ImageRefusedError
    ? { code: err.code, reason: err.reason }
    : err;
}

describe("probeImage", () => {
  it.each<[string, ImageMime, 8 | 16, () => Sharp]>([
    ["8-bit.png", PNG, 8, () => flat(30, 20).png()],
    ["16-bit.png", PNG, 16, () => gray16(30, 20, 500).png()],
    ["8-bit.jpg", JPEG, 8, () => flat(30, 20).jpeg()],
    ["8-bit.tif", TIFF, 8, () => flat(30, 20).tiff()],
    ["16-bit.tif", TIFF, 16, () => gray16(30, 20, 500).tiff(LOSSLESS)],
  ])("reads the header of %s", async (name, mime, bitDepth, image) => {
    const header = await probeImage(await saved(name, image()), mime);
    expect(header).toMatchObject({ width: 30, height: 20, bitDepth, pages: 1 });
  });

  it("counts the pages and gives the size of the first", async () => {
    const pages = sharp(Buffer.alloc(30 * 60), {
      raw: { width: 30, height: 60, channels: 1, pageHeight: 20 },
    }).tiff();
    const header = await probeImage(await saved("stack.tif", pages), TIFF);
    expect(header).toMatchObject({ width: 30, height: 20, pages: 3 });
  });

  it("gives a TIFF's calibration, and none without resolution tags", async () => {
    const resolution = { num: 39076884, den: 10000, unit: 3 };
    const tagged = await saved("tagged.tif", tiff({ resolution }));
    expect((await probeImage(tagged, TIFF)).calibration).toEqual({
      unit: "um",
      pixelsPerUnit: 0.39076884,
      source: "tiff-meta",
    });

    const untagged = await saved("untagged.tif", tiff());
    expect(await probeImage(untagged, TIFF)).not.toHaveProperty("calibration");
  });

  it.each([
    [1200, "printScale", "calibration"],
    [1201, "calibration", "printScale"],
  ])("gives %i dpi as its %s", async (num, given, other) => {
    const resolution = { num, den: 1, unit: 2 };
    const header = await probeImage(
      await saved(`${num}-dpi.tif`, tiff({ resolution })),
      TIFF,
    );
    expect(header).toHaveProperty(`${given}.source`, "tiff-meta");
    expect(header).toHaveProperty(`${given}.pixelsPerUnit`, num / 25_400);
    expect(header).not.toHaveProperty(other);
  });
});

describe("makeWorkingCopy", () => {
  it("says which file it was made from, as a header read on its own does", async () => {
    const resolution = { num: 10_000, den: 1, unit: 3 };
    const file = await saved("stamped.tif", tiff({ resolution }));
    const { size, mtimeMs } = await stat(file);
    const { header } = await makeWorkingCopy(file, TIFF);
    expect(header.stamp).toMatchObject({ bytes: size, mtimeMs });
    expect(header.calibration?.pixelsPerUnit).toBe(1);
    expect(await probeImage(file, TIFF)).toEqual(header);
  });

  it.each([
    ["wide", 3000, 1500, 2048, 1024],
    ["tall", 1000, 4000, 512, 2048],
    ["small", 300, 200, 300, 200],
  ])("sizes a %s image", async (name, width, height, copyW, copyH) => {
    const file = await saved(`${name}.png`, flat(width, height).png());
    const copy = await makeWorkingCopy(file, PNG);
    expect([copy.width, copy.height]).toEqual([copyW, copyH]);
    expect(copy.rgba.length).toBe(copyW * copyH * 4);
    expect(pixel(copy, copyW - 1, copyH - 1)).toEqual([255, 0, 0, 255]);
  });

  it("scales 16-bit values to 8 bits", async () => {
    const file = await saved(
      "gray.tif",
      gray16(3000, 30, 12345).tiff(LOSSLESS),
    );
    const copy = await makeWorkingCopy(file, TIFF);
    expect(copy.width).toBe(2048);
    expect(pixel(copy, 1000, 10)).toEqual([48, 48, 48, 255]);
  });

  it.each(["lzw", "deflate", "packbits", "jpeg", "webp"] as const)(
    "opens a TIFF with %s compression",
    async (compression) => {
      const image = flat(64, 64).tiff({ compression, quality: 100 });
      const file = await saved(`${compression}.tif`, image);
      expect(colour(await makeWorkingCopy(file, TIFF), 32, 32)).toBe("red");
    },
  );

  it("gives the new picture when the file was replaced on disk", async () => {
    const file = await saved("replaced.png", flat(30, 20, "red").png());
    expect(colour(await makeWorkingCopy(file, PNG), 5, 5)).toBe("red");
    await saved("replaced.png", flat(30, 20, "blue").png());
    expect(colour(await makeWorkingCopy(file, PNG), 5, 5)).toBe("blue");
  });

  it("opens a JPEG with stray bytes between its markers", async () => {
    const jpeg = (await flat(64, 64).jpeg().toBuffer()) as Buffer;
    const stray = Buffer.concat([
      jpeg.subarray(0, 2),
      Buffer.alloc(3),
      jpeg.subarray(2),
    ]);
    const file = await saved("stray.jpg", stray);
    expect(colour(await makeWorkingCopy(file, JPEG), 32, 32)).toBe("red");
  });
});

/** A TIFF whose pixels all have these values, one per channel. */
function filled(
  values: readonly number[],
  opts: Partial<TiffBytesOptions> = {},
  [width, height] = [40, 30],
): Buffer {
  const all = Array.from({ length: width * height }, () => values).flat();
  const samples =
    opts.bitsPerSample === 16 ? new Uint16Array(all) : new Uint8Array(all);
  const pixels = new Uint8Array(samples.buffer);
  return tiff({ width, height, channels: values.length, pixels, ...opts });
}

describe("channels beyond the colours", () => {
  const RGB = 2;
  const CMYK = 5;
  const SMALL: [number, number] = [40, 30];
  const LARGE: [number, number] = [3000, 20];

  it.each<[string, number[], Partial<TiffBytesOptions>, number[]]>([
    ["a second stain", [100, 200], { extraSamples: [0] }, [100, 100, 100]],
    ["one without a tag", [100, 0], {}, [100, 100, 100]],
    ["five stains", [100, 1, 2, 3, 4], {}, [100, 100, 100]],
    ["a 16-bit stain", [12345, 0], { bitsPerSample: 16 }, [48, 48, 48]],
    [
      "a saved selection",
      [200, 100, 50, 0],
      { photometric: RGB, extraSamples: [0] },
      [200, 100, 50],
    ],
    [
      "two saved selections",
      [200, 100, 50, 0, 9],
      { photometric: RGB, extraSamples: [0, 0] },
      [200, 100, 50],
    ],
    [
      "a selection beside CMYK",
      [0, 0, 0, 0, 0],
      { photometric: CMYK, extraSamples: [0] },
      [255, 255, 255],
    ],
  ])("leave the picture opaque: %s", async (_name, values, opts, colour) => {
    // Reduced too, because sharp takes the channel into account for that.
    for (const size of [SMALL, LARGE]) {
      const file = await saved("extra.tif", filled(values, opts, size));
      const copy = await makeWorkingCopy(file, TIFF);
      expect(copy.rgba.length).toBe(copy.width * copy.height * 4);
      expect(pixel(copy, 9, 9)).toEqual([...colour, 255]);
      const shown = pixel(
        await decoded((await preview(file, TIFF)).webp),
        5,
        5,
      );
      shown.forEach((value, i) => {
        expect(Math.abs(value - [...colour, 255][i]!)).toBeLessThanOrEqual(3);
      });
    }
  });

  it("are kept when they are transparency", async () => {
    const opts: Partial<TiffBytesOptions> = { extraSamples: [2] };
    const file = await saved("clear.tif", filled([100, 200], opts));
    expect(pixel(await makeWorkingCopy(file, TIFF), 9, 9)).toEqual([
      100, 100, 100, 200,
    ]);
  });

  it("are counted for a gray file, whose other channels the user misses", async () => {
    const channelsOf = async (bytes: Buffer) =>
      (await probeImage(await saved("counted.tif", bytes), TIFF)).channels;
    expect(await channelsOf(filled([1, 2, 3]))).toBe(3);
    expect(await channelsOf(filled([1]))).toBeUndefined();
    expect(await channelsOf(filled([1, 2], { extraSamples: [2] }))).toBe(
      undefined,
    );
    expect(await channelsOf(filled([1, 2, 3, 4], { photometric: RGB }))).toBe(
      undefined,
    );
  });

  it("leave nothing behind in the temporary folder", async () => {
    const file = await saved("extra.tif", filled([100, 200]));
    const ours = async () =>
      (await readdir(tmpdir())).filter((f) => f.startsWith("mosaic-picture-"));
    const before = await ours();
    await makeWorkingCopy(file, TIFF);
    await preview(file, TIFF);
    expect(await ours()).toEqual(before);
  });
});

describe("a 16-bit gray picture with a colour profile", () => {
  const table = Array.from({ length: 64 }, (_, i) => (i / 63) ** 3);
  const srgb = [2.4, 1 / 1.055, 0.055 / 1.055, 1 / 12.92, 0.04045] as const;

  it.each<[string, GrayCurve]>([
    ["a gamma of 1.8", { gamma: 1.8 }],
    ["a table", { table }],
    ["sRGB's own curve", { parametric: srgb }],
  ])("has the gray of its 8-bit copy: %s", async (_name, curve) => {
    const icc = grayProfile(curve);
    for (const value of [0, 20, 120, 200, 255]) {
      const of8 = await saved("p8.tif", filled([value], { icc }));
      const of16 = await saved(
        "p16.tif",
        filled([value * 257], { icc, bitsPerSample: 16 }),
      );
      const [want] = pixel(await makeWorkingCopy(of8, TIFF), 9, 9);
      const [got, , , alpha] = pixel(await makeWorkingCopy(of16, TIFF), 9, 9);
      expect(Math.abs(got! - want!)).toBeLessThanOrEqual(1);
      expect(alpha).toBe(255);
    }
  });

  it("is lighter with a gamma of 1.8, as the system shows it", async () => {
    const icc = grayProfile({ gamma: 1.8 });
    const bytes = filled([30840], { icc, bitsPerSample: 16 });
    const copy = await makeWorkingCopy(await saved("p.tif", bytes), TIFF);
    expect(pixel(copy, 9, 9)).toEqual([139, 139, 139, 255]);
  });
});

describe("rotation tags", () => {
  // Orientation 6 asks for a quarter turn clockwise: left becomes top.
  const rotated = () => redBlue(100, 50).withMetadata({ orientation: 6 });

  it.each<[string, ImageMime, () => Sharp]>([
    ["rotated.jpg", JPEG, () => rotated().jpeg({ quality: 100 })],
    ["rotated.png", PNG, () => rotated().png()],
  ])("turns %s upright, header and copy", async (name, mime, image) => {
    const file = await saved(name, image());
    expect(await probeImage(file, mime)).toMatchObject({
      width: 50,
      height: 100,
    });
    const copy = await makeWorkingCopy(file, mime);
    expect([copy.width, copy.height]).toEqual([50, 100]);
    expect([colour(copy, 25, 10), colour(copy, 25, 90)]).toEqual([
      "red",
      "blue",
    ]);
  });

  it("ignores a TIFF's, in header and copy", async () => {
    const file = await saved("rotated.tif", rotated().tiff(LOSSLESS));
    expect((await sharp(file).metadata()).orientation).toBe(6);
    expect(await probeImage(file, TIFF)).toMatchObject({
      width: 100,
      height: 50,
    });
    const copy = await makeWorkingCopy(file, TIFF);
    expect([copy.width, copy.height]).toEqual([100, 50]);
    expect([colour(copy, 10, 25), colour(copy, 90, 25)]).toEqual([
      "red",
      "blue",
    ]);
  });
});

describe("previews", () => {
  it.each<[string, ImageMime, () => Sharp, number[], number[]]>([
    // 112 / 300 of 200 is 74.7.
    ["wide.png", PNG, () => redBlue(300, 200).png(), [300, 200], [112, 75]],
    ["small.png", PNG, () => redBlue(40, 30).png(), [40, 30], [40, 30]],
    [
      "turned.jpg",
      JPEG,
      () => redBlue(600, 300).withMetadata({ orientation: 8 }).jpeg(),
      [300, 600],
      [56, 112],
    ],
  ])(
    "fits %s in the size asked for and tells the original's",
    async (name, mime, image, original, size) => {
      const file = await saved(name, image());
      const made = await makePreview(file, mime, 112);
      expect([made.width, made.height]).toEqual(original);
      const { width, height } = await decoded(made.webp);
      expect([width, height]).toEqual(size);
    },
  );

  it("shows 16-bit images and transparency as the working copy does", async () => {
    const gray = await saved("g16.tif", gray16(20, 20, 30_000).tiff(LOSSLESS));
    const clear = await saved(
      "clear.png",
      sharp({
        create: {
          width: 20,
          height: 20,
          channels: 4,
          background: { r: 255, g: 0, b: 0, alpha: 0.5 },
        },
      }).png(),
    );
    for (const [file, mime] of [
      [gray, TIFF],
      [clear, PNG],
    ] as const) {
      const copy = pixel(await makeWorkingCopy(file, mime), 10, 10);
      const { webp } = await preview(file, mime);
      const shown = pixel(await decoded(webp), 10, 10);
      // WebP moves a colour by a few steps.
      const off = copy.map((value, i) => Math.abs(value - shown[i]!));
      expect(Math.max(...off)).toBeLessThanOrEqual(3);
    }
  });
});

describe("refusals", () => {
  it.each<[string, ImageMime]>([
    ["gone.png", PNG],
    ["gone.jpg", JPEG],
    ["gone.tif", TIFF],
  ])("calls %s missing", async (name, mime) => {
    const file = inDir(name);
    const missing = { code: "missing", reason: "the file is missing" };
    expect(await refusal(probeImage(file, mime))).toEqual(missing);
    expect(await refusal(makeWorkingCopy(file, mime))).toEqual(missing);
    expect(await refusal(preview(file, mime))).toEqual(missing);
  });

  it.each<[string, Partial<TiffBytesOptions>]>([
    [
      "32-bit images are not supported",
      { bitsPerSample: 32, sampleFormat: 2, compression: 50000 },
    ],
    ["12-bit images are not supported", { bitsPerSample: 12 }],
    [
      "signed 16-bit images are not supported",
      { bitsPerSample: 16, sampleFormat: 2, compression: 50000 },
    ],
    ["signed 8-bit images are not supported", { sampleFormat: 2 }],
    ["Zstandard compression is not supported", { compression: 50000 }],
    ["LZMA compression is not supported", { compression: 34925 }],
    ["JPEG 2000 compression is not supported", { compression: 34712 }],
    ["JPEG 2000 compression is not supported", { compression: 33005 }],
    ["its compression is not supported", { compression: 50002 }],
    // 16-bit floating point, which sharp would decode to black.
    [DAMAGED, { bitsPerSample: 16, sampleFormat: 3 }],
  ])("refuses a TIFF: %s (%o)", async (reason, opts) => {
    const file = await saved("refused.tif", tiff(opts));
    const expected = { code: "refused", reason };
    expect(await refusal(probeImage(file, TIFF))).toEqual(expected);
    expect(await refusal(makeWorkingCopy(file, TIFF))).toEqual(expected);
    expect(await refusal(preview(file, TIFF))).toEqual(expected);
  });

  it.each<[string, Partial<TiffBytesOptions>, number[]]>([
    ["CIELab images are not supported", { photometric: 8 }, [150, 20, 236]],
    [
      "transparency beside other extra channels is not supported",
      { photometric: 2, extraSamples: [2, 0] },
      [200, 100, 50, 128, 9],
    ],
  ])("refuses a TIFF: %s", async (reason, opts, values) => {
    const file = await saved("refused.tif", filled(values, opts));
    const expected = { code: "refused", reason };
    expect(await refusal(probeImage(file, TIFF))).toEqual(expected);
    expect(await refusal(makeWorkingCopy(file, TIFF))).toEqual(expected);
  });

  it.skipIf(process.platform === "win32")(
    "says that a file may not be read, instead of calling it damaged",
    async () => {
      const file = await saved("locked.png", flat(4, 3).png());
      await chmod(file, 0o000);
      expect(await refusal(probeImage(file, PNG))).toEqual({
        code: "refused",
        reason: "you don't have permission to read it",
      });
      await chmod(file, 0o600);
    },
  );

  it.each<[string, ImageMime]>([
    ["text.png", PNG],
    ["text.tif", TIFF],
  ])("refuses %s, which is not an image", async (name, mime) => {
    const file = await saved(name, Buffer.from("not an image at all"));
    const damaged = { code: "refused", reason: DAMAGED };
    expect(await refusal(probeImage(file, mime))).toEqual(damaged);
    expect(await refusal(makeWorkingCopy(file, mime))).toEqual(damaged);
    expect(await refusal(preview(file, mime))).toEqual(damaged);
  });

  /** A good image: zeros after its end only make the file longer. */
  async function ofLength(bytes: number): Promise<string> {
    const file = await saved("long.png", flat(4, 3).png());
    await truncate(file, bytes);
    return file;
  }

  it.each([
    ["header", probeImage],
    ["copy", makeWorkingCopy],
    ["preview", preview],
  ])("refuses the %s of a file over 4 GB", async (_, read) => {
    const file = await ofLength(4_000_000_001);
    await expect(read(file, PNG)).rejects.toMatchObject({
      code: "refused",
      reason: "it is 4.1 GB, and the limit is 4 GB",
    });
  });

  it("opens a file of exactly 4 GB", async () => {
    const file = await ofLength(4_000_000_000);
    expect(await probeImage(file, PNG)).toMatchObject({ width: 4, height: 3 });
  });

  it("refuses the copy and the preview, not the header, of a TIFF cut off in its pixels", async () => {
    const pixels = new Uint8Array(30_000).fill(100);
    const file = await saved(
      "truncated.tif",
      tiff({ width: 300, height: 300, pixels }),
    );
    expect(await probeImage(file, TIFF)).toMatchObject({
      width: 300,
      height: 300,
    });
    const damaged = { code: "refused", reason: DAMAGED };
    expect(await refusal(makeWorkingCopy(file, TIFF))).toEqual(damaged);
    expect(await refusal(preview(file, TIFF))).toEqual(damaged);
  });
});

it("opens an image over sharp's own limit of 268 million pixels", async () => {
  // All black at one bit per pixel: 34 MB that deflate to 34 kB.
  const file = await saved(
    "huge.tif",
    tiff({
      width: 20_000,
      height: 14_000,
      bitsPerSample: 1,
      compression: 8,
      pixels: deflateSync(new Uint8Array(2_500 * 14_000)),
    }),
  );
  expect(await probeImage(file, TIFF)).toMatchObject({
    width: 20_000,
    height: 14_000,
  });
  const copy = await makeWorkingCopy(file, TIFF);
  expect([copy.width, copy.height]).toEqual([2048, 1434]);
});

describe("a file that is reached through a link", () => {
  it("says which one it is, and says nothing without a link", async () => {
    await mkdir(inDir("real"));
    const real = await saved("real/x.png", flat(4, 4).png());
    await symlink(inDir("real"), inDir("folder-link"), "junction");
    await symlink(real, inDir("link.png"));
    for (const link of [inDir("folder-link/x.png"), inDir("link.png")]) {
      expect((await probeImage(link, PNG)).realPath).toBe(real);
      const { header } = await makeWorkingCopy(link, PNG);
      expect(header.realPath).toBe(real);
    }
    expect(await probeImage(real, PNG)).not.toHaveProperty("realPath");
  });
});
