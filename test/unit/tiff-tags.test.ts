import { describe, expect, it } from "vitest";
import { writeFile } from "node:fs/promises";
import {
  calibrationFromTags,
  readTiffTags,
  type TiffTags,
} from "../../src/main/images/tiff-tags";
import { tiffBytes, type TiffBytesOptions } from "../helpers/tiff-bytes";
import { tempDir } from "../helpers/temp-dir";

const inDir = tempDir("tiff-tags");

async function tagsOf(bytes: Uint8Array): Promise<TiffTags> {
  const file = inDir("image.tif");
  await writeFile(file, bytes);
  return readTiffTags(file);
}

function gray8(opts: Partial<TiffBytesOptions> = {}): Buffer {
  return tiffBytes({
    width: 2,
    height: 2,
    bitsPerSample: 8,
    pixels: new Uint8Array(4),
    ...opts,
  });
}

/** Where a tag's entry starts in a classic little-endian file. */
function entryAt(bytes: Buffer, tag: number): number {
  const count = bytes.readUInt16LE(8);
  for (let i = 0; i < count; i++) {
    const at = 10 + i * 12;
    if (bytes.readUInt16LE(at) === tag) return at;
  }
  throw new Error(`The file has no tag ${tag}.`);
}

/** Renames a tag to a private number, which leaves the file without it. */
function dropTag(bytes: Buffer, tag: number): Buffer {
  bytes.writeUInt16LE(65000, entryAt(bytes, tag));
  return bytes;
}

describe("calibration from a file's resolution tags", () => {
  it.each([
    ["645/100 px per cm", { num: 645, den: 100, unit: 3 }, 0.000645],
    ["300 px per inch", { num: 300, den: 1, unit: 2 }, 0.011811023622],
  ])("reads %s as px per µm", async (_name, resolution, expected) => {
    const cal = calibrationFromTags(await tagsOf(gray8({ resolution })));
    expect(cal?.unit).toBe("um");
    expect(cal?.source).toBe("tiff-meta");
    expect(cal?.pixelsPerUnit).toBeCloseTo(expected, 12);
  });

  it.each([
    ["the unit is 1 (none)", { num: 300, den: 1, unit: 1 }],
    ["the unit is unknown", { num: 300, den: 1, unit: 42 }],
    ["the numerator is zero", { num: 0, den: 1, unit: 2 }],
    ["the denominator is zero", { num: 300, den: 0, unit: 2 }],
  ])("gives none when %s", async (_name, resolution) => {
    const tags = await tagsOf(gray8({ resolution }));
    expect(calibrationFromTags(tags)).toBeUndefined();
  });

  it("gives none when the vertical resolution is another one", async () => {
    const resolution = { num: 1000, den: 1, unit: 3, vertical: 500 };
    const tags = await tagsOf(gray8({ resolution }));
    expect(calibrationFromTags(tags)).toBeUndefined();
  });

  it("allows for a vertical resolution that is only rounded differently", async () => {
    const resolution = { num: 100_000, den: 10, unit: 3, vertical: 100_001 };
    const tags = await tagsOf(gray8({ resolution }));
    expect(calibrationFromTags(tags)?.pixelsPerUnit).toBeCloseTo(1, 9);
  });

  it("takes the horizontal resolution of a file without a vertical one", async () => {
    const bytes = gray8({ resolution: { num: 10_000, den: 1, unit: 3 } });
    const tags = await tagsOf(dropTag(bytes, 283));
    expect(calibrationFromTags(tags)?.pixelsPerUnit).toBeCloseTo(1, 9);
  });

  it.each([
    ["XResolution", 282],
    ["ResolutionUnit", 296],
  ])("gives none when %s is missing", async (_name, tag) => {
    const bytes = gray8({ resolution: { num: 300, den: 1, unit: 2 } });
    const tags = await tagsOf(dropTag(bytes, tag));
    expect(calibrationFromTags(tags)).toBeUndefined();
  });
});

describe("readTiffTags", () => {
  it.each([
    ["classic, little-endian", false, true],
    ["classic, big-endian", false, false],
    ["BigTIFF, little-endian", true, true],
    ["BigTIFF, big-endian", true, false],
  ])("reads every tag exactly: %s", async (_name, bigTiff, littleEndian) => {
    const tags = await tagsOf(
      tiffBytes({
        width: 2,
        height: 2,
        bitsPerSample: 16,
        sampleFormat: 2,
        compression: 5,
        resolution: { num: 39076884, den: 10000, unit: 3 },
        bigTiff,
        littleEndian,
        pixels: new Uint8Array(8),
      }),
    );
    expect(tags).toEqual({
      bitsPerSample: 16,
      sampleFormat: 2,
      compression: 5,
      photometric: 1,
      samplesPerPixel: 1,
      extraSample: 0,
      xResolution: 3907.6884,
      yResolution: 3907.6884,
      resolutionUnit: 3,
    });
  });

  it("reads what the channels are", async () => {
    const tags = await tagsOf(
      gray8({
        photometric: 2,
        channels: 5,
        extraSamples: [2, 0],
        pixels: new Uint8Array(20),
      }),
    );
    expect(tags).toMatchObject({
      photometric: 2,
      samplesPerPixel: 5,
      extraSample: 2,
    });
  });

  it("falls back to 8-bit, unsigned, uncompressed and no unit", async () => {
    const bytes = dropTag(dropTag(gray8(), 258), 259);
    expect(await tagsOf(bytes)).toEqual({
      bitsPerSample: 8,
      sampleFormat: 1,
      compression: 1,
      photometric: 1,
      samplesPerPixel: 1,
      extraSample: 0,
      resolutionUnit: 1,
    });
  });

  it("follows a per-channel bit depth list stored outside the table", async () => {
    const bytes = gray8({ pixels: new Uint8Array([16, 0, 16, 0, 16, 0]) });
    const at = entryAt(bytes, 258);
    bytes.writeUInt32LE(3, at + 4);
    bytes.writeUInt32LE(bytes.length - 6, at + 8);
    expect((await tagsOf(bytes)).bitsPerSample).toBe(16);
  });

  it("reads a resolution stored as a DOUBLE", async () => {
    const bytes = gray8({ resolution: { num: 1, den: 1, unit: 3 } });
    const at = entryAt(bytes, 282);
    bytes.writeUInt16LE(12, at + 2);
    bytes.writeDoubleLE(3907.6884, bytes.readUInt32LE(at + 8));
    expect((await tagsOf(bytes)).xResolution).toBe(3907.6884);
  });

  it("throws for a file that is not a TIFF", async () => {
    const png = Buffer.alloc(64);
    png.write("\x89PNG\r\n\x1a\n", "latin1");
    await expect(tagsOf(png)).rejects.toThrow("Not a TIFF file.");
  });

  it("throws when the tag table lies past the end of the file", async () => {
    const classic = gray8();
    classic.writeUInt32LE(classic.length, 4);
    await expect(tagsOf(classic)).rejects.toThrow(/past the end/);

    const big = gray8({ bigTiff: true });
    big.writeBigUInt64LE(2n ** 63n, 8);
    await expect(tagsOf(big)).rejects.toThrow(/past the end/);
  });

  it("throws when the file ends inside the tag table", async () => {
    await expect(tagsOf(gray8().subarray(0, 60))).rejects.toThrow(
      /past the end/,
    );
  });
});
