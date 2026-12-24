import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import {
  FigureFile,
  type FigureFileOptions,
} from "../../src/main/export/figure-file";
import { tiffBytes } from "../../src/renderer/model/export-size";
import { pixelsOf } from "../helpers/image-pixels";

let dir: string;
let made = 0;

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "mosaic-figure-file-"));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

function figureFile(opts: Partial<FigureFileOptions> = {}): FigureFile {
  made += 1;
  return new FigureFile(path.join(dir, `${made}.tif`), {
    width: 6,
    height: 4,
    depth: 8,
    base: [10, 20, 30],
    ...opts,
  });
}

describe("FigureFile", () => {
  it("is a plain RGB TIFF of 300 dpi from the start, filled with the base colour", async () => {
    const figure = figureFile();
    figure.close();
    expect(await sharp(figure.filePath).metadata()).toMatchObject({
      format: "tiff",
      width: 6,
      height: 4,
      channels: 3,
      depth: "uchar",
      density: 300,
    });
    const { at } = await pixelsOf(figure.filePath);
    expect(at(0, 0)).toEqual([10, 20, 30]);
    expect(at(5, 3)).toEqual([10, 20, 30]);
  });

  it("spreads the base colour over the whole range in 16 bits", async () => {
    const figure = figureFile({ depth: 16, base: [255, 1, 0] });
    figure.close();
    const { at } = await pixelsOf(figure.filePath);
    expect(at(3, 2)).toEqual([65535, 257, 0]);
  });

  it("declares strips that together cover a figure of many of them", async () => {
    // 3 MB in strips of 1 MB, the last one shorter.
    const figure = figureFile({ width: 1000, height: 1001 });
    figure.writeRect(
      { x: 999, y: 1000, width: 1, height: 1 },
      Uint8Array.of(1, 2, 3),
    );
    figure.close();
    const { at } = await pixelsOf(figure.filePath);
    expect(at(999, 1000)).toEqual([1, 2, 3]);
    expect(at(998, 1000)).toEqual([10, 20, 30]);
    const { size } = await stat(figure.filePath);
    const pixels = tiffBytes({ width: 1000, height: 1001 }, 8);
    expect(size - pixels).toBeGreaterThan(0);
    expect(size - pixels).toBeLessThan(500);
  });

  it("writes a rectangle in its place and reads rows back", () => {
    const figure = figureFile({ depth: 16, base: [0, 0, 0] });
    figure.writeRect(
      { x: 4, y: 1, width: 2, height: 2 },
      Uint16Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12345),
    );
    const rows = figure.readRows(1, 2);
    figure.close();
    const row = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    expect([...rows]).toEqual([
      ...[...row, 1, 2, 3, 4, 5, 6],
      ...[...row, 7, 8, 9, 10, 11, 12345],
    ]);
  });

  it.each([8, 16] as const)("fills a rectangle in %i bits", (depth) => {
    const figure = figureFile({ depth, base: [0, 0, 0] });
    figure.fillRect({ x: 4, y: 1, width: 2, height: 2 }, [255, 1, 2]);
    figure.fillRect({ x: 0, y: 0, width: 0, height: 4 }, [9, 9, 9]);
    const rows = [0, 1, 2, 3].map((y) => [...figure.readRows(y, 1)]);
    figure.close();
    const color = [255, 1, 2].map((v) => v * (depth === 16 ? 257 : 1));
    const blank = new Array<number>(18).fill(0);
    const filled = [...blank.slice(0, 12), ...color, ...color];
    expect(rows).toEqual([blank, filled, filled, blank]);
  });

  it.each([8, 16] as const)("blends an overlay in %i bits", (depth) => {
    const figure = figureFile({ depth });
    const scaled = (...rgb: number[]) =>
      rgb.map((value) => value * (depth === 16 ? 257 : 1));
    figure.blend({
      x: 1,
      y: 2,
      width: 3,
      height: 1,
      // Nothing, all of it, and 51 / 255: a fifth.
      rgba: Uint8Array.of(
        ...[255, 255, 255, 0],
        ...[200, 100, 50, 255],
        ...[60, 120, 180, 51],
      ),
    });
    const row = [...figure.readRows(2, 1)];
    figure.close();
    expect(row).toEqual([
      ...scaled(10, 20, 30, 10, 20, 30),
      ...scaled(200, 100, 50),
      ...scaled(20, 40, 60),
      ...scaled(10, 20, 30, 10, 20, 30),
    ]);
  });
});
