import { describe, expect, it } from "vitest";
import { readdirSync } from "node:fs";
import { truncate, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { FigureFile } from "../../src/main/export/figure-file";
import { paintPicture } from "../../src/main/export/paint-picture";
import { makeWorkingCopy } from "../../src/main/images/read-image";
import type { ExportPicture } from "../../src/preload/api";
import {
  fullExportSize,
  type ExportDepth,
} from "../../src/renderer/model/export-size";
import { DEFAULT_GLOBAL_STYLE } from "../../src/renderer/model/global-style";
import {
  DEFAULT_TRANSFORM,
  type PanelTransform,
} from "../../src/renderer/model/panels";
import type { Figure } from "../../src/renderer/model/types";
import {
  computePanelRects,
  sourceToFigure,
} from "../../src/renderer/render/coords";
import { exportLayout } from "../../src/renderer/render/export-layout";
import { picturesOf } from "../helpers/export-pictures";
import { grayProfile } from "../helpers/gray-profile";
import { tempDir } from "../helpers/temp-dir";
import { tiffBytes } from "../helpers/tiff-bytes";
import { pixelsOf } from "../helpers/image-pixels";

const inDir = tempDir("paint-picture");
interface Painting {
  width: number;
  height: number;
  depth?: ExportDepth;
  picture: Partial<ExportPicture> & { filePath: string };
}

async function painted({ width, height, depth = 8, picture }: Painting) {
  const file = inDir("figure.tif");
  const figure = new FigureFile(file, {
    width,
    height,
    depth,
    base: [0, 0, 255],
  });
  const whole = { x: 0, y: 0, width, height };
  try {
    await paintPicture(
      figure,
      {
        kind: "picture",
        mime: "image/png",
        clip: whole,
        target: whole,
        crop: null,
        rotation: 0,
        flipH: false,
        flipV: false,
        ...picture,
      },
      inDir("scratch.tif"),
    );
  } finally {
    figure.close();
  }
  return pixelsOf(file);
}

/** 3 × 2 pixels, whose red says which one it is: 10, 20, 30 / 40, 50, 60. */
async function numbered(): Promise<string> {
  const pixels = Buffer.alloc(3 * 2 * 3);
  for (let i = 0; i < 6; i++) pixels[i * 3] = (i + 1) * 10;
  const raw = { width: 3, height: 2, channels: 3 } as const;
  await sharp(pixels, { raw }).png().toFile(inDir("numbered.png"));
  return inDir("numbered.png");
}

describe("paintPicture", () => {
  it.each<[string, Partial<ExportPicture>, number[][]]>([
    [
      "as it is",
      {},
      [
        [10, 20, 30],
        [40, 50, 60],
      ],
    ],
    [
      "mirrored",
      { flipH: true },
      [
        [30, 20, 10],
        [60, 50, 40],
      ],
    ],
    [
      "upside down",
      { flipV: true },
      [
        [40, 50, 60],
        [10, 20, 30],
      ],
    ],
    [
      "at 180°",
      { rotation: 180 },
      [
        [60, 50, 40],
        [30, 20, 10],
      ],
    ],
    // Clockwise: the left column becomes the top row.
    [
      "at 90°",
      { rotation: 90 },
      [
        [40, 10],
        [50, 20],
        [60, 30],
      ],
    ],
    [
      "at 270°",
      { rotation: 270 },
      [
        [30, 60],
        [20, 50],
        [10, 40],
      ],
    ],
    // The canvas flips first.
    [
      "mirrored, then at 90°",
      { rotation: 90, flipH: true },
      [
        [60, 30],
        [50, 20],
        [40, 10],
      ],
    ],
    [
      "upside down, then at 270°",
      { rotation: 270, flipV: true },
      [
        [60, 30],
        [50, 20],
        [40, 10],
      ],
    ],
  ])("copies every pixel at 1:1 %s", async (_name, turn, reds) => {
    const width = reds[0]!.length;
    const height = reds.length;
    const { at } = await painted({
      width,
      height,
      picture: { filePath: await numbered(), ...turn },
    });
    expect(reds.map((row, y) => row.map((_, x) => at(x, y)[0]))).toEqual(reds);
  });

  it("paints only inside the panel, and leaves the base where no image is", async () => {
    const { at } = await painted({
      width: 6,
      height: 4,
      picture: {
        filePath: await numbered(),
        clip: { x: 1, y: 1, width: 4, height: 2 },
        target: { x: 3, y: 0, width: 3, height: 2 },
      },
    });
    const row = (y: number) => [0, 1, 2, 3, 4, 5].map((x) => at(x, y));
    const base = [0, 0, 255];
    expect(row(0)).toEqual([base, base, base, base, base, base]);
    expect(row(1)).toEqual([base, base, base, [40, 0, 0], [50, 0, 0], base]);
    expect(row(2)).toEqual([base, base, base, base, base, base]);
  });

  it("leaves the panel alone when the image is panned out of it", async () => {
    const { at } = await painted({
      width: 6,
      height: 4,
      picture: {
        filePath: await numbered(),
        clip: { x: 0, y: 0, width: 3, height: 4 },
        target: { x: 3, y: 0, width: 3, height: 2 },
      },
    });
    expect([at(2, 0), at(3, 0)]).toEqual([
      [0, 0, 255],
      [0, 0, 255],
    ]);
  });

  it("removes its scratch files", async () => {
    // A resized 16-bit image needs two.
    await painted({
      width: 60,
      height: 45,
      depth: 16,
      picture: { filePath: await flat16(1, 12345), mime: "image/tiff" },
    });
    const left = readdirSync(inDir()).filter((name) =>
      name.startsWith("scratch"),
    );
    expect(left).toEqual([]);
  });

  it("refuses an original whose pixels are damaged", async () => {
    await sharp({
      create: { width: 200, height: 200, channels: 3, background: "red" },
    })
      .png({ compressionLevel: 0 })
      .toFile(inDir("cut.png"));
    await truncate(inDir("cut.png"), 60_000);
    await expect(
      painted({
        width: 200,
        height: 200,
        picture: { filePath: inDir("cut.png") },
      }),
    ).rejects.toMatchObject({ code: "refused" });
  });

  it("refuses an original over 4 GB", async () => {
    const filePath = inDir("long.png");
    await sharp({
      create: { width: 20, height: 20, channels: 3, background: "red" },
    })
      .png()
      .toFile(filePath);
    await truncate(filePath, 4_000_000_001);
    await expect(
      painted({ width: 20, height: 20, picture: { filePath } }),
    ).rejects.toMatchObject({ reason: "it is 4.1 GB, and the limit is 4 GB" });
  });
});

/** One flat colour, `value` in every channel. */
async function flat16(
  channels: 1 | 3,
  value: number,
  [width, height] = [40, 30],
): Promise<string> {
  const pixels = new Uint16Array(width * height * channels).fill(value);
  const file = inDir(`flat-${channels}.tif`);
  await sharp(pixels, { raw: { width, height, channels } })
    .toColourspace(channels === 1 ? "grey16" : "rgb16")
    .tiff({ compression: "lzw" })
    .toFile(file);
  return file;
}

describe("paintPicture: values", () => {
  it.each([
    ["grey", 1, 1],
    ["colour", 3, 1],
    ["grey, enlarged", 1, 1.7],
    // `sharp` makes 12309 to 12339 of it.
    ["grey, reduced", 1, 0.333],
    ["colour, reduced", 3, 0.707],
  ] as const)(
    "keeps a flat 16-bit area of 12345 in %s (B10)",
    async (_name, channels, scale) => {
      const [width, height] = [Math.round(300 * scale), 20];
      const { at } = await painted({
        width,
        height,
        depth: 16,
        picture: {
          filePath: await flat16(channels, 12345, [300, 40]),
          mime: "image/tiff",
        },
      });
      const found = new Set<number>();
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++)
          for (const value of at(x, y)) found.add(value);
      expect([...found]).toEqual([12345]);
    },
  );

  it("gives a 16-bit image its top 8 bits in an 8-bit figure", async () => {
    const { at } = await painted({
      width: 40,
      height: 30,
      picture: { filePath: await flat16(1, 12345), mime: "image/tiff" },
    });
    expect(at(10, 10)).toEqual([48, 48, 48]);
  });

  it("spreads an 8-bit image over all of a 16-bit figure's range", async () => {
    const { at } = await painted({
      width: 3,
      height: 2,
      depth: 16,
      picture: { filePath: await numbered() },
    });
    expect(at(2, 1)).toEqual([60 * 257, 0, 0]);
  });

  it.each([
    [8, [51, 0, 204]],
    [16, [51 * 257, 0, 204 * 257]],
  ] as const)(
    "lets the base show through transparency in %i bits",
    async (depth, expected) => {
      const file = inDir("fifth.png");
      await sharp({
        create: {
          width: 4,
          height: 4,
          channels: 4,
          background: { r: 255, g: 0, b: 0, alpha: 0.2 },
        },
      })
        .png()
        .toFile(file);
      const { at } = await painted({
        width: 4,
        height: 4,
        depth,
        picture: { filePath: file },
      });
      expect(at(1, 1)).toEqual(expected);
    },
  );

  it("lets the base show through a resized 16-bit image", async () => {
    const pixels = new Uint16Array(4 * 4 * 4);
    for (let i = 0; i < 16; i++) pixels.set([65535, 0, 0, 13107], i * 4);
    const file = inDir("fifth-16.png");
    await sharp(pixels, { raw: { width: 4, height: 4, channels: 4 } })
      .toColourspace("rgb16")
      .png()
      .toFile(file);
    const { at } = await painted({
      width: 6,
      height: 6,
      depth: 16,
      picture: { filePath: file },
    });
    expect(at(3, 3)).toEqual([51 * 257, 0, 204 * 257]);
  });

  it("gives an image with a colour profile the editor's colours in 16 bits", async () => {
    const pixels = new Uint16Array(20 * 20 * 3);
    for (let i = 0; i < 400; i++) pixels.set([50000, 12345, 3000], i * 3);
    const file = inDir("profile.png");
    await sharp(pixels, { raw: { width: 20, height: 20, channels: 3 } })
      .toColourspace("rgb16")
      .withIccProfile("p3")
      .png()
      .toFile(file);
    const { at } = await painted({
      width: 20,
      height: 20,
      depth: 16,
      picture: { filePath: file },
    });
    const editor = await makeWorkingCopy(file, "image/png");
    expect(at(5, 5).map((value) => Math.round(value / 257))).toEqual([
      ...editor.rgba.subarray(0, 3),
    ]);
  });

  it.each([1, 0.5, 1.7])(
    "gives a gray 16-bit image with a profile that profile's values, at %f",
    async (scale) => {
      const file = inDir("gray-profile.tif");
      const samples = new Uint16Array(40 * 40).fill(30840);
      await writeFile(
        file,
        tiffBytes({
          width: 40,
          height: 40,
          bitsPerSample: 16,
          icc: grayProfile({ gamma: 1.8 }),
          pixels: new Uint8Array(samples.buffer),
        }),
      );
      const side = 40 * scale;
      const picture = { filePath: file, mime: "image/tiff" as const };
      const deep = await painted({
        width: side,
        height: side,
        depth: 16,
        picture,
      });
      // (30840 / 65535) ** 1.8 is the light, which sRGB then encodes.
      expect(deep.at(5, 5)).toEqual([35669, 35669, 35669]);
      const flat = await painted({ width: side, height: side, picture });
      expect(flat.at(5, 5)).toEqual([139, 139, 139]);
      expect(readdirSync(inDir())).not.toContain("scratch.tif.plain");
    },
  );

  it("paints a picture with a second gray channel from its first alone", async () => {
    const file = inDir("two.tif");
    const samples = new Uint16Array(2 * 40 * 40).map((_, i) =>
      i % 2 === 0 ? 12345 : 32768,
    );
    await writeFile(
      file,
      tiffBytes({
        width: 40,
        height: 40,
        channels: 2,
        bitsPerSample: 16,
        pixels: new Uint8Array(samples.buffer),
      }),
    );
    for (const side of [40, 20]) {
      const picture = { filePath: file, mime: "image/tiff" as const };
      const { at } = await painted({
        width: side,
        height: side,
        depth: 16,
        picture,
      });
      expect(at(9, 9)).toEqual([12345, 12345, 12345]);
    }
  });

  it("reaches the panel's edge when half a pixel is rounded differently", async () => {
    const file = inDir("dark.png");
    await sharp({
      create: { width: 20, height: 20, channels: 3, background: "black" },
    })
      .png()
      .toFile(file);
    // The panel's edge was 31.5 and is 32; the picture's is the same line.
    const { at } = await painted({
      width: 32,
      height: 32,
      picture: {
        filePath: file,
        target: { x: 0, y: 0, width: 31.499999999999996, height: 31.5 - 1e-12 },
      },
    });
    expect(at(31, 31)).toEqual([0, 0, 0]);
  });

  it("enlarges an edge without values beyond either side of it", async () => {
    const pixels = Buffer.alloc(20 * 20 * 3, 60);
    for (let i = 0; i < 400; i++)
      if (i % 20 >= 10) pixels.fill(200, i * 3, i * 3 + 3);
    await sharp(pixels, { raw: { width: 20, height: 20, channels: 3 } })
      .png()
      .toFile(inDir("edge.png"));
    const { at } = await painted({
      width: 200,
      height: 200,
      picture: { filePath: inDir("edge.png") },
    });
    const reds = Array.from({ length: 200 }, (_, x) => at(x, 100)[0]!);
    expect(Math.min(...reds)).toBe(60);
    expect(Math.max(...reds)).toBe(200);
  });

  it("stands a JPEG with a rotation tag upright", async () => {
    const pixels = Buffer.alloc(40 * 20 * 3);
    // Red on the left, black on the right, before the rotation.
    for (let i = 0; i < 800; i++) if (i % 40 < 20) pixels[i * 3] = 255;
    await sharp(pixels, { raw: { width: 40, height: 20, channels: 3 } })
      .withMetadata({ orientation: 6 })
      .jpeg({ quality: 100, chromaSubsampling: "4:4:4" })
      .toFile(inDir("tagged.jpg"));
    const { at } = await painted({
      width: 20,
      height: 40,
      picture: { filePath: inDir("tagged.jpg"), mime: "image/jpeg" },
    });
    expect(at(10, 5)[0]).toBeGreaterThan(245);
    expect(at(10, 35)[0]).toBeLessThan(10);
  });
});

describe("paintPicture: positions", () => {
  const IMAGE = { width: 900, height: 600 };
  /** Centres of the black marks, in source px. */
  const MARKS = [
    [300, 220],
    [520, 220],
    [300, 400],
  ] as const;

  async function marked(): Promise<string> {
    const { width, height } = IMAGE;
    const pixels = Buffer.alloc(width * height * 3, 255);
    for (const [cx, cy] of MARKS) {
      for (let y = cy - 6; y < cy + 6; y++) {
        const from = (y * width + cx - 6) * 3;
        pixels.fill(0, from, from + 12 * 3);
      }
    }
    await sharp(pixels, { raw: { width, height, channels: 3 } })
      .png()
      .toFile(inDir("marked.png"));
    return inDir("marked.png");
  }

  // `sourceToFigure` is where the editor puts a point of the image.
  it.each<[string, number, Partial<PanelTransform>]>([
    ["reduced", 0.8, {}],
    ["zoomed and panned", 2.3, { zoom: 2.5, panX: 13.4, panY: -21.7 }],
    [
      "cropped, zoomed, panned, at 90° and mirrored",
      3.7,
      {
        crop: { x: 0.213, y: 0.257, w: 0.531, h: 0.513 },
        zoom: 1.3,
        rotation: 90,
        flipH: true,
        panX: 12,
        panY: 31,
      },
    ],
    [
      "cropped, at 270° and upside down",
      1.9,
      {
        crop: { x: 0.213, y: 0.257, w: 0.531, h: 0.513 },
        rotation: 270,
        flipV: true,
        zoom: 1.3,
        panX: 110,
      },
    ],
    ["filling the panel at 180°", 1.4, { fit: "cover", rotation: 180 }],
  ])(
    "puts marks within 2 px of the editor's place: %s (B15)",
    async (_name, scale, change) => {
      const transform = { ...DEFAULT_TRANSFORM, ...change };
      const figure: Figure = {
        canvas: { widthPx: 400, heightPx: 300, background: "#FFFFFF" },
        grid: { rows: 1, cols: 1, gutterPx: 3, gutterColor: "#FFFFFF" },
        panels: [
          {
            panelId: "p1",
            row: 0,
            col: 0,
            kind: "image",
            imageId: "a",
            transform,
          },
        ],
        annotations: [],
        globalStyle: DEFAULT_GLOBAL_STYLE,
      };
      const filePath = await marked();
      const pool = new Map([
        [
          "a",
          {
            id: "a",
            filename: "marked.png",
            filePath,
            mime: "image/png" as const,
            bitDepth: 8 as const,
            ...IMAGE,
          },
        ],
      ]);
      const size = fullExportSize(400, 300, scale);
      const [picture] = picturesOf(exportLayout(figure, pool, size));
      const { at } = await painted({ ...size, picture: picture! });

      const panel = computePanelRects(figure)[0]!;
      const { width, height } = IMAGE;
      const expected = MARKS.map(([x, y]) =>
        sourceToFigure(panel, transform, width, height, x, y),
      ).map(({ fx, fy }) => ({ x: fx * scale, y: fy * scale }));
      for (const mark of expected) {
        const found = darkCentre(at, size, mark);
        expect(Math.abs(found.x - mark.x)).toBeLessThan(2);
        expect(Math.abs(found.y - mark.y)).toBeLessThan(2);
      }
    },
  );

  /** The centre of the darkness within 40 px of where a mark should be. */
  function darkCentre(
    at: (x: number, y: number) => number[],
    size: { width: number; height: number },
    near: { x: number; y: number },
  ) {
    let sum = 0;
    let sumX = 0;
    let sumY = 0;
    for (let y = Math.floor(near.y) - 40; y < near.y + 40; y++) {
      for (let x = Math.floor(near.x) - 40; x < near.x + 40; x++) {
        if (x < 0 || y < 0 || x >= size.width || y >= size.height) continue;
        const [red = 0, , blue = 0] = at(x, y);
        // The base is blue, so it doesn't count as dark.
        const dark = blue === 255 && red === 0 ? 0 : 255 - red;
        sum += dark;
        sumX += dark * (x + 0.5);
        sumY += dark * (y + 0.5);
      }
    }
    return { x: sumX / sum, y: sumY / sum };
  }
});
