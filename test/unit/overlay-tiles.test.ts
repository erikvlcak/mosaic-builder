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

/** Where the figure has something on top, in px of the finished file. */
let drawn: { x: number; y: number }[];
let onTile: () => void;

// Marks `drawn` when the text annotation is drawn, and keeps the marks
// until it is cleared.
class FakeCanvas {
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
        if (scale === SIZE.scale) this.corner = { x: -x, y: -y };
      },
      clearRect: () => {
        this.marks = [];
      },
      measureText: () => ({ width: 0 }),
      fillText: () => {
        const { x, y } = this.corner;
        this.marks.push(...drawn.map((p) => ({ x: p.x - x, y: p.y - y })));
      },
      getImageData: (_x: number, _y: number, width: number, height: number) => {
        onTile();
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

  it("gives other tasks a turn after each tile, also a blank one", async () => {
    drawn = [];
    const order: string[] = [];
    onTile = () => {
      order.push("tile");
      setImmediate(() => order.push("other task"));
    };
    await sent();
    expect(order).toEqual(Array(4).fill(["tile", "other task"]).flat());
  });

  it("stops at the next tile after a cancel, also between blank ones (B14)", async () => {
    drawn = [];
    let tiles = 0;
    onTile = () => {
      tiles += 1;
    };
    const send = vi.fn(() => Promise.resolve(true));
    await sendOverlay(FIGURE, new Map(), SIZE, send, () => tiles === 2);
    expect(tiles).toBe(2);
    expect(send).not.toHaveBeenCalled();
  });

  it("stops when the export has ended", async () => {
    drawn = [
      { x: 0, y: 0 },
      { x: 4999, y: 0 },
    ];
    expect(await sent(false)).toHaveLength(1);
  });
});
