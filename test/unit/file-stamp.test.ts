import { utimes, writeFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { fileStamp } from "../../src/main/file-stamp";
import { tempDir } from "../helpers/temp-dir";

const inDir = tempDir("file-stamp");
const TIME = new Date("2026-01-01T12:00:00Z");

async function stampOf(name: string, content: Buffer) {
  const file = inDir(name);
  await writeFile(file, content);
  await utimes(file, TIME, TIME);
  return fileStamp(file);
}

describe("fileStamp", () => {
  it.each([
    ["small", 3000],
    ["large", 1_440_000],
  ])(
    "tells two %s files of the same size and time apart",
    async (name, size) => {
      const dark = await stampOf(`${name}-dark.tif`, Buffer.alloc(size, 20));
      const light = await stampOf(`${name}-light.tif`, Buffer.alloc(size, 230));
      expect({ ...dark, sample: "" }).toEqual({ ...light, sample: "" });
      expect(dark).not.toEqual(light);
    },
  );

  it.each(["start", "end"])("sees the %s of a large file", async (where) => {
    const content = Buffer.alloc(1_000_001, 1);
    const before = await stampOf("large.tif", content);
    content[where === "start" ? 0 : content.length - 1] = 2;
    expect(await stampOf("large.tif", content)).not.toEqual(before);
  });

  it("is the same for a file that nobody touched", async () => {
    const before = await stampOf("same.tif", Buffer.alloc(100_000, 1));
    expect(await fileStamp(inDir("same.tif"))).toEqual(before);
  });
});
