import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { inflateSync } from "node:zlib";
import sharp from "sharp";
import { encodeJpeg, encodePdf, encodePng } from "../../src/main/export/encode";
import {
  FigureFile,
  type FigureFileOptions,
} from "../../src/main/export/figure-file";
import { pixelsOf } from "../helpers/image-pixels";
import { tempDir } from "../helpers/temp-dir";

const inDir = tempDir("encode");
async function withFigure(
  opts: Partial<FigureFileOptions>,
  work: (figure: FigureFile) => Promise<void>,
): Promise<void> {
  const figure = new FigureFile(inDir("figure.tif"), {
    width: 40,
    height: 30,
    depth: 8,
    base: [255, 255, 255],
    ...opts,
  });
  try {
    await work(figure);
  } finally {
    figure.close();
  }
}

/** Puts one pixel in the last row, where a wrong row length shows. */
function mark(figure: FigureFile, rgb: number[]): void {
  const pixels = figure.samples(1);
  pixels.set(rgb);
  figure.writeRect({ x: 7, y: 29, width: 1, height: 1 }, pixels);
}

describe("encodePng", () => {
  it.each([
    [8, [200, 100, 50], "uchar"],
    [16, [12345, 1, 65535], "ushort"],
  ] as const)("keeps every pixel in %i bits", async (depth, rgb, stored) => {
    await withFigure({ depth, base: [10, 20, 30] }, async (figure) => {
      mark(figure, [...rgb]);
      const progress: number[] = [];
      await encodePng(figure, inDir("a.png"), (done) => progress.push(done));
      expect(await sharp(inDir("a.png")).metadata()).toMatchObject({
        format: "png",
        width: 40,
        height: 30,
        depth: stored,
        channels: 3,
      });
      const { at } = await pixelsOf(inDir("a.png"));
      const base = [10, 20, 30].map((v) => (depth === 16 ? v * 257 : v));
      expect([at(6, 29), at(7, 29), at(8, 29)]).toEqual([base, rgb, base]);
      expect(progress.at(-1)).toBe(1);
    });
  });

  it("reports how far it is with a figure larger than one block", async () => {
    // 60 MB in blocks of 32 MB.
    await withFigure({ width: 5000, height: 4000 }, async (figure) => {
      const progress: number[] = [];
      await encodePng(figure, inDir("b.png"), (done) => progress.push(done));
      expect(progress).toHaveLength(2);
      expect(progress[0]).toBeGreaterThan(0.5);
      expect(progress[0]).toBeLessThan(0.6);
      const { at, height } = await pixelsOf(inDir("b.png"));
      expect(height).toBe(4000);
      expect(at(4999, 3999)).toEqual([255, 255, 255]);
    });
  });

  it("fails when the file can't be written", async () => {
    await withFigure({}, async (figure) => {
      await expect(
        encodePng(figure, inDir("no-such-folder/a.png"), () => {}),
      ).rejects.toThrow(/ENOENT/);
    });
  });
});

/** As the TIFF: a figure is then as large in a document from any of them. */
it("says 300 dpi in a PNG and a JPEG", async () => {
  await withFigure({}, async (figure) => {
    await encodePng(figure, inDir("dpi.png"), () => {});
    await encodeJpeg(figure, inDir("dpi.jpg"), 90);
    for (const name of ["dpi.png", "dpi.jpg", "figure.tif"]) {
      const { density } = await sharp(inDir(name)).metadata();
      expect([name, Math.round(density!)]).toEqual([name, 300]);
    }
  });
});

describe("encodeJpeg", () => {
  it("writes a JPEG whose size follows the quality", async () => {
    await withFigure({ width: 300, height: 200 }, async (figure) => {
      const pixels = figure.samples(300 * 200);
      // A coarse pattern, so that there is something to lose.
      for (let i = 0; i < pixels.length; i++) pixels[i] = (i * 37) % 251;
      figure.writeRect({ x: 0, y: 0, width: 300, height: 200 }, pixels);
      await encodeJpeg(figure, inDir("low.jpg"), 20);
      await encodeJpeg(figure, inDir("high.jpg"), 100);
      expect(await sharp(inDir("low.jpg")).metadata()).toMatchObject({
        format: "jpeg",
        width: 300,
        height: 200,
        chromaSubsampling: "4:2:0",
      });
      expect(await sharp(inDir("high.jpg")).metadata()).toMatchObject({
        chromaSubsampling: "4:4:4",
      });
      const [low, high] = await Promise.all(
        ["low.jpg", "high.jpg"].map((name) => readFile(inDir(name))),
      );
      expect(high!.length).toBeGreaterThan(low!.length * 2);
    });
  });
});

/** The file as text, one character per byte, so that offsets stay true. */
async function pdfText(name: string): Promise<string> {
  return (await readFile(inDir(name))).toString("latin1");
}

function pdfObject(text: string, id: number): string {
  const table = text.slice(Number(/startxref\n(\d+)/.exec(text)![1]));
  // The first two lines are "xref" and the number of entries.
  const offset = Number(table.split("\n")[2 + id]!.slice(0, 10));
  const object = text.slice(offset);
  expect(object.startsWith(`${id} 0 obj\n`)).toBe(true);
  return object;
}

describe("encodePdf", () => {
  it("holds the figure's pixels in an image as long as it says", async () => {
    await withFigure({ base: [10, 20, 30] }, async (figure) => {
      mark(figure, [200, 100, 50]);
      await encodePdf(figure, inDir("a.pdf"), () => {});
    });
    const text = await pdfText("a.pdf");
    expect(text.startsWith("%PDF-1.6\n")).toBe(true);
    expect(text.endsWith("%%EOF\n")).toBe(true);

    const length = Number(/obj\n(\d+)\nendobj/.exec(pdfObject(text, 6))![1]);
    const image = pdfObject(text, 5);
    const from = image.indexOf("stream\n") + "stream\n".length;
    expect(image.slice(from + length)).toMatch(/^\nendstream\nendobj\n/);
    const rows = inflateSync(
      Buffer.from(image.slice(from, from + length), "latin1"),
    );
    // One filter byte, then 40 RGB pixels.
    expect(rows).toHaveLength(30 * (1 + 40 * 3));
    const last = rows.subarray(29 * 121);
    // "Sub": the first pixel as it is, the others as differences to the left.
    expect([...last.subarray(0, 7)]).toEqual([1, 10, 20, 30, 0, 0, 0]);
    expect([...last.subarray(1 + 7 * 3, 1 + 8 * 3)]).toEqual([190, 80, 20]);
  });

  it("makes the page the figure's size at 160 px per inch", async () => {
    await withFigure({ width: 1200, height: 800 }, (figure) =>
      encodePdf(figure, inDir("b.pdf"), () => {}),
    );
    const page = pdfObject(await pdfText("b.pdf"), 3);
    // 7.5 × 5 inches.
    expect(page).toContain("/MediaBox [0 0 540 360]");
    expect(page).toContain("/UserUnit 1 ");
  });

  it("uses a larger unit for a page side over 14,400 points", async () => {
    await withFigure({ width: 65_500, height: 160 }, (figure) =>
      encodePdf(figure, inDir("c.pdf"), () => {}),
    );
    const page = pdfObject(await pdfText("c.pdf"), 3);
    // 29,475 × 72 points in units of 3.
    expect(page).toContain("/MediaBox [0 0 9825 24]");
    expect(page).toContain("/UserUnit 3 ");
  });
});
