import type { ExportOverlay, PixelRect } from "../../preload/api";
import type { ExportSize } from "../model/export-size";
import type { ImagePoolItem } from "../model/pool";
import type { Figure } from "../model/types";
import { drawFigureOverlay } from "../render/draw-figure";

/** 32 MB of pixels. */
const TILE_WIDTH = 4096;
const TILE_HEIGHT = 2048;

/**
 * Draws what an export has on top of its pictures and hands it over piece by
 * piece, because a canvas of the whole figure takes gigabytes and comes out
 * blank above 268 million pixels. `send` resolves false to stop. It is not
 * called for blank tiles, so `isCanceled` is asked before every tile.
 */
export async function sendOverlay(
  figure: Figure,
  pool: Map<string, ImagePoolItem>,
  size: ExportSize,
  send: (overlay: ExportOverlay) => Promise<boolean>,
  isCanceled: () => boolean = () => false,
): Promise<void> {
  const canvas = new OffscreenCanvas(TILE_WIDTH, TILE_HEIGHT);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (ctx === null) throw new Error("the annotations can't be drawn");
  for (const tile of tilesOf(size)) {
    if (isCanceled()) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, TILE_WIDTH, TILE_HEIGHT);
    ctx.setTransform(size.scale, 0, 0, size.scale, -tile.x, -tile.y);
    drawFigureOverlay(ctx, figure, pool);
    const { data } = ctx.getImageData(0, 0, tile.width, tile.height);
    if (!isBlank(data)) {
      const { buffer, byteOffset, byteLength } = data;
      const rgba = new Uint8Array(buffer, byteOffset, byteLength);
      if (!(await send({ ...tile, rgba }))) return;
    }
    await otherTasks();
  }
}

/**
 * Without a pause a run of blank tiles freezes the window, and Cancel with it
 * (large images, design D15). Not a timer: Chromium slows those down to one a
 * second in a hidden window.
 */
function otherTasks(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });
}

function tilesOf({ width, height }: ExportSize): PixelRect[] {
  const tiles: PixelRect[] = [];
  for (let y = 0; y < height; y += TILE_HEIGHT) {
    for (let x = 0; x < width; x += TILE_WIDTH) {
      tiles.push({
        x,
        y,
        width: Math.min(TILE_WIDTH, width - x),
        height: Math.min(TILE_HEIGHT, height - y),
      });
    }
  }
  return tiles;
}

/** Most of a figure has nothing on top. A pixel without alpha is all zeros. */
function isBlank(data: Uint8ClampedArray): boolean {
  const pixels = new Uint32Array(
    data.buffer,
    data.byteOffset,
    data.byteLength / 4,
  );
  for (let i = 0; i < pixels.length; i++) if (pixels[i] !== 0) return false;
  return true;
}
