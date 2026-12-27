import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExportOverlay } from "../../src/preload/api";
import { sendOverlay } from "../../src/renderer/export/overlay-tiles";
import { fullExportSize } from "../../src/renderer/model/export-size";
import { DEFAULT_GLOBAL_STYLE } from "../../src/renderer/model/global-style";
import type { Figure } from "../../src/renderer/model/types";

/** 1000 × 600 figure px, times 5: two tiles across and two down. */
const FIGURE: Figure = {
  canvas: { widthPx: 1000, heightPx: 600, background: "#FFFFFF" },
  grid: { rows: 1, cols: 1, gutterPx: 0, gutterColor: "#FFFFFF" },
  panels: [{ row: 0, col: 0, kind: "placeholder", label: "" }],
  annotations: [
    {
      id: "t",
      kind: "text",
      z: 0,
      x: 0,
      y: 0,
      text: "Text",
      font: "Arial",
      sizePt: 12,
      bold: false,
      italic: false,
      color: "#000000",
    },
  ],
  globalStyle: DEFAULT_GLOBAL_STYLE,
};
const SIZE = fullExportSize(1000, 600, 5);

const TILE_WIDTH = 4096;

/** Where the figure has something on top, in px of the finished file. */
let drawn: { x: number; y: number }[];
let onTile: () => void;

/** Something in each of the four tiles. */
const CORNERS = [
  { x: 0, y: 0 },
  { x: 4999, y: 0 },
  { x: 0, y: 2999 },
  { x: 4999, y: 2999 },
];

// Marks `drawn` when the text annotation is drawn, and keeps the marks
// until it is cleared.
class FakeCanvas {
  private scale = 1;
  private corner = { x: 0, y: 0 };
  private marks: { x: number; y: number }[] = [];
  constructor(
    readonly width: number,
    readonly height: number,
  ) {}
  getContext(): unknown {
    const own: Record<string, unknown> = {
      setTransform: (scale: number, ...rest: number[]) => {
        const [, , , x = 0, y = 0] = rest;
        if (scale === undefined || rest.length === 0) return;
        this.scale = scale;
        this.corner = { x: -x, y: -y };
      },
      clearRect: () => {
        this.marks = [];
      },
      measureText: () => ({ width: 0 }),
      fillText: () => {
        const { x, y } = this.corner;
        const by = this.scale / SIZE.scale;
        this.marks.push(
          ...drawn.map((p) => ({
            x: Math.floor(p.x * by) - x,
            y: Math.floor(p.y * by) - y,
          })),
        );
      },
      getImageData: (_x: number, _y: number, width: number, height: number) => {
        if (this.width === TILE_WIDTH) onTile();
        const data = new Uint8ClampedArray(width * height * 4);
        for (const { x, y } of this.marks) {
          if (x < 0 || y < 0 || x >= width || y >= height) continue;
          data[(y * width + x) * 4 + 3] = 255;
        }
        return { data };
      },
    };
    return new Proxy(own, {
      get: (target, key: string) => target[key] ?? (() => {}),
    });
  }
}

beforeEach(() => {
  onTile = () => {};
  vi.stubGlobal("OffscreenCanvas", FakeCanvas);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function sent(goesOn = true): Promise<ExportOverlay[]> {
  const tiles: ExportOverlay[] = [];
  await sendOverlay(FIGURE, new Map(), SIZE, (tile) => {
    tiles.push(tile);
    return Promise.resolve(goesOn);
  });
  return tiles;
}

describe("sendOverlay", () => {
  it("sends the parts of the figure that have something on top", async () => {
    drawn = [
      { x: 10, y: 20 },
      { x: 4999, y: 2999 },
    ];
    const tiles = await sent();
    expect(tiles.map(({ rgba: _, ...place }) => place)).toEqual([
      { x: 0, y: 0, width: 4096, height: 2048 },
      { x: 4096, y: 2048, width: 904, height: 952 },
    ]);
    const [first, last] = tiles;
    expect(first!.rgba).toHaveLength(4096 * 2048 * 4);
    expect(first!.rgba[(20 * 4096 + 10) * 4 + 3]).toBe(255);
    expect(last!.rgba.at(-1)).toBe(255);
  });

  it("sends nothing for a figure with nothing on top", async () => {
    drawn = [];
    expect(await sent()).toEqual([]);
  });

  // Each reading takes 32 MB, which a large figure adds up to gigabytes.
  it("reads no tile that nothing is near", async () => {
    drawn = [{ x: 10, y: 20 }];
    let tiles = 0;
    onTile = () => {
      tiles += 1;
    };
    expect(await sent()).toHaveLength(1);
    expect(tiles).toBe(1);
  });

  // Text can come out a little wider at one size than at another.
  it("reads a tile that something ends just before", async () => {
    drawn = [{ x: 4096 - 100, y: 20 }];
    let tiles = 0;
    onTile = () => {
      tiles += 1;
    };
    expect(await sent()).toHaveLength(1);
    expect(tiles).toBe(2);
  });

  it("gives other tasks a turn after each tile", async () => {
    drawn = CORNERS;
    const order: string[] = [];
    onTile = () => {
      order.push("tile");
      setImmediate(() => order.push("other task"));
    };
    await sent();
    expect(order).toEqual(Array(4).fill(["tile", "other task"]).flat());
  });

  it("stops at the next tile after a cancel (B14)", async () => {
    drawn = CORNERS;
    let tiles = 0;
    onTile = () => {
      tiles += 1;
    };
    const send = vi.fn(() => Promise.resolve(true));
    await sendOverlay(FIGURE, new Map(), SIZE, send, () => tiles === 2);
    expect(tiles).toBe(2);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("stops when the export has ended", async () => {
    drawn = [
      { x: 0, y: 0 },
      { x: 4999, y: 0 },
    ];
    expect(await sent(false)).toHaveLength(1);
  });
});
