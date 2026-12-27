import type { ExportOverlay, PixelRect } from "../../preload/api";
import type { ExportSize } from "../model/export-size";
import type { ImagePoolItem } from "../model/pool";
import type { Figure } from "../model/types";
import { drawFigureOverlay } from "../render/draw-figure";

/** 32 MB of pixels. */
const TILE_WIDTH = 4096;
const TILE_HEIGHT = 2048;

/** Of the overview, in figure px: text is a little wider at some sizes. */
const MARGIN = 32;
const OVERVIEW_SCALE = 2;

/**
 * Draws what an export has on top of its pictures and hands it over piece by
 * piece, because a canvas of the whole figure takes gigabytes and comes out
 * blank above 268 million pixels. `send` resolves false to stop. It is not
 * called for blank tiles, so `isCanceled` is asked before every tile.
 *
 * Reading a tile takes 32 MB, which the browser gives back late. So one that
 * nothing is near isn't read at all.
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
  const mayHaveSomething = overviewOf(figure, pool);
  for (const tile of tilesOf(size)) {
    if (isCanceled()) return;
    if (!mayHaveSomething(tile, size.scale)) continue;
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

/** Tells whether there is something on top in a tile, or near it. */
function overviewOf(
  figure: Figure,
  pool: Map<string, ImagePoolItem>,
): (tile: PixelRect, scale: number) => boolean {
  const width = Math.ceil(figure.canvas.widthPx * OVERVIEW_SCALE);
  const height = Math.ceil(figure.canvas.heightPx * OVERVIEW_SCALE);
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (ctx === null) throw new Error("the annotations can't be drawn");
  ctx.setTransform(OVERVIEW_SCALE, 0, 0, OVERVIEW_SCALE, 0, 0);
  drawFigureOverlay(ctx, figure, pool);
  const { data } = ctx.getImageData(0, 0, width, height);
  return (tile, scale) => {
    const near = (edge: number, by: number, side: number): number => {
      const at = Math.round((edge / scale + by) * OVERVIEW_SCALE);
      return Math.min(Math.max(0, at), side);
    };
    const left = near(tile.x, -MARGIN, width);
    const right = near(tile.x + tile.width, MARGIN, width);
    const bottom = near(tile.y + tile.height, MARGIN, height);
    for (let y = near(tile.y, -MARGIN, height); y < bottom; y++) {
      for (let x = left; x < right; x++) {
        if (data[(y * width + x) * 4 + 3] !== 0) return true;
      }
    }
    return false;
  };
}

/**
 * Without a pause a run of tiles freezes the window, and Cancel with it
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
