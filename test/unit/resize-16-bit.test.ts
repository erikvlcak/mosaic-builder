import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeSync, openSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { bytesOf } from "../../src/main/export/figure-file";
import { resizedRows, type Kernel } from "../../src/main/export/resize-16-bit";

const WHITE = [65535, 65535, 65535];
let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "mosaic-resize-"));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

interface Source {
  pixels: Uint16Array;
  width: number;
  channels: number;
}

type Place = [x: number, y: number, width: number, height: number];

/** The part of the resized image that starts at `x`, `y`; all by default. */
function resized(
  { pixels, width, channels }: Source,
  [toWidth, toHeight]: [number, number],
  kernel: Kernel,
  [x, y, w, h]: Place = [0, 0, toWidth, toHeight],
): number[][] {
  const file = path.join(dir, "source");
  writeFileSync(file, bytesOf(pixels));
  const fd = openSync(file, "r");
  try {
    const height = pixels.length / width / channels;
    const source = { fd, pixelsAt: 0, width, height, channels };
    const across = { resized: toWidth, shownFrom: x, shown: w };
    const down = { resized: toHeight, shownFrom: y, shown: h };
    return Array.from(
      resizedRows(source, across, down, kernel, WHITE),
      (row) => [...row],
    );
  } finally {
    closeSync(fd);
  }
}

const reds = (row: number[]) => row.filter((_, i) => i % 3 === 0);

describe("resizedRows", () => {
  it("mixes neighbours by their distance when it enlarges", () => {
    const source = {
      pixels: Uint16Array.of(1000, 3000),
      width: 2,
      channels: 1,
    };
    // Centres of the four at -0.25, 0.25, 0.75 and 1.25 source px.
    expect(resized(source, [4, 1], "linear").map(reds)).toEqual([
      [1000, 1500, 2500, 3000],
    ]);
  });

  it("averages all that becomes one pixel when it reduces", () => {
    const pixels = Uint16Array.from({ length: 90 }, (_, x) =>
      x % 2 ? 40000 : 0,
    );
    const source = { pixels, width: 90, channels: 1 };
    const middle = resized(source, [30, 1], "lanczos3")
      .flatMap(reds)
      .slice(3, -3);
    expect(Math.min(...middle)).toBeGreaterThan(19000);
    expect(Math.max(...middle)).toBeLessThan(21000);
  });

  it("resizes as sharp does in 8 bits, where sharp is right", async () => {
    // Waves of 60 px and 40 px, which survive the reduction.
    const [width, height] = [300, 200];
    const eight = Uint8Array.from({ length: width * height }, (_, i) => {
      const [x, y] = [i % width, Math.floor(i / width)];
      return 128 + 60 * Math.sin(x / 9.55) + 50 * Math.cos(y / 6.37);
    });
    const raw = { width, height, channels: 1 } as const;
    const byIt = (await sharp(eight, { raw })
      .resize(210, 71, { fit: "fill", kernel: "lanczos3" })
      .toColourspace("b-w")
      .raw()
      .toBuffer()) as Buffer;
    const pixels = Uint16Array.from(eight, (v) => v * 257);
    const ours = resized({ pixels, width, channels: 1 }, [210, 71], "lanczos3")
      .flatMap(reds)
      .map((v) => v / 257);
    const furthest = ours.reduce(
      (most, v, i) => Math.max(most, Math.abs(v - byIt[i]!)),
      0,
    );
    expect(ours).toHaveLength(210 * 71);
    expect(furthest).toBeLessThan(2);
  });

  it("makes a part of it as it makes the whole", () => {
    const pixels = Uint16Array.from({ length: 40 * 30 * 3 }, (_, i) =>
      i % 2 ? i * 7 : 60000 - i * 9,
    );
    const source = { pixels, width: 40, channels: 3 };
    const whole = resized(source, [23, 17], "lanczos3");
    const part = resized(source, [23, 17], "lanczos3", [5, 8, 11, 6]);
    expect(part).toEqual(
      whole.slice(8, 14).map((row) => row.slice(5 * 3, 16 * 3)),
    );
  });

  it("stays within 16 bits beside an edge", () => {
    const pixels = Uint16Array.from({ length: 100 }, (_, x) =>
      x < 50 ? 0 : 65535,
    );
    const [row] = resized(
      { pixels, width: 100, channels: 1 },
      [70, 1],
      "lanczos3",
    );
    expect(
      reds(row!)
        .slice(0, 34)
        .every((v) => v < 5000),
    ).toBe(true);
    expect(
      reds(row!)
        .slice(-34)
        .every((v) => v > 60000),
    ).toBe(true);
  });

  it("doesn't mix in the colour of transparent pixels", () => {
    // Black that shows, beside red that doesn't.
    const pixels = Uint16Array.of(0, 0, 0, 65535, 65535, 0, 0, 0);
    const source = { pixels, width: 2, channels: 4 };
    // Half black, half the white below it.
    expect(resized(source, [1, 1], "linear")).toEqual([[32768, 32768, 32768]]);
  });
});
