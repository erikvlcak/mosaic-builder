/**
 * The crop window's geometry. The window shows the picture turned and flipped
 * as its panel does, so what is dragged and every ratio go by that. The crop is
 * stored by the picture as it is in its file (`PanelCrop`).
 */

import type { PanelCrop, PanelTransform } from "./panels";

export const FULL_CROP: PanelCrop = { x: 0, y: 0, w: 1, h: 1 };

export type CropHandle = "nw" | "n" | "ne" | "w" | "e" | "sw" | "s" | "se";

/** The smallest side of a crop, as a share of the picture. */
const MIN_SIDE = 0.02;

type Turn = Pick<PanelTransform, "rotation" | "flipH" | "flipV">;
type Spot = readonly [u: number, v: number];

/** As the canvas draws it: flipped first, then turned clockwise. */
function spotAsShown([u, v]: Spot, { rotation, flipH, flipV }: Turn): Spot {
  const x = flipH ? 1 - u : u;
  const y = flipV ? 1 - v : v;
  switch (rotation) {
    case 0:
      return [x, y];
    case 90:
      return [1 - y, x];
    case 180:
      return [1 - x, 1 - y];
    case 270:
      return [y, 1 - x];
  }
}

function spotInSource([u, v]: Spot, { rotation, flipH, flipV }: Turn): Spot {
  // The turn back is the one that makes a whole turn of the two.
  const back = ((360 - rotation) % 360) as Turn["rotation"];
  const [x, y] = spotAsShown([u, v], {
    rotation: back,
    flipH: false,
    flipV: false,
  });
  return [flipH ? 1 - x : x, flipV ? 1 - y : y];
}

function between([x1, y1]: Spot, [x2, y2]: Spot): PanelCrop {
  const [x, y] = [Math.min(x1, x2), Math.min(y1, y2)];
  return { x, y, w: Math.max(x1, x2) - x, h: Math.max(y1, y2) - y };
}

export function cropAsShown({ x, y, w, h }: PanelCrop, t: Turn): PanelCrop {
  return between(spotAsShown([x, y], t), spotAsShown([x + w, y + h], t));
}

/** The inverse of `cropAsShown`. */
export function cropInSource({ x, y, w, h }: PanelCrop, t: Turn): PanelCrop {
  return between(spotInSource([x, y], t), spotInSource([x + w, y + h], t));
}

/**
 * `crop` with its middle kept and `ratio` times as wide as high. All of it is in
 * shares of the picture: a square of 800 × 600 px has the ratio 0.75.
 */
export function cropToRatio(crop: PanelCrop, ratio: number): PanelCrop {
  const cx = crop.x + crop.w / 2;
  const cy = crop.y + crop.h / 2;
  const w = fitting(crop.w, ratio, roomAbout(cx), roomAbout(cy));
  const h = w / ratio;
  return within({ x: cx - w / 2, y: cy - h / 2, w, h });
}

/**
 * `start` with a handle dragged by (dx, dy). What lies across from the handle
 * stays in place. With a ratio an edge grows the crop to both sides, and the
 * crop stops as soon as one of its sides is at the picture's edge.
 */
export function resizeCrop(
  start: PanelCrop,
  handle: CropHandle,
  { dx, dy, ratio }: { dx: number; dy: number; ratio: number | null },
): PanelCrop {
  const isWest = handle.includes("w");
  const isEast = handle.includes("e");
  const isNorth = handle.includes("n");
  const isSouth = handle.includes("s");
  const right = start.x + start.w;
  const bottom = start.y + start.h;
  const byX = isWest ? -dx : isEast ? dx : 0;
  const byY = isNorth ? -dy : isSouth ? dy : 0;

  if (ratio === null) {
    const w = clamp(start.w + byX, MIN_SIDE, isWest ? right : 1 - start.x);
    const h = clamp(start.h + byY, MIN_SIDE, isNorth ? bottom : 1 - start.y);
    return within({
      x: isWest ? right - w : start.x,
      y: isNorth ? bottom - h : start.y,
      w,
      h,
    });
  }

  const cx = start.x + start.w / 2;
  const cy = start.y + start.h / 2;
  const roomX = isWest ? right : isEast ? 1 - start.x : roomAbout(cx);
  const roomY = isNorth ? bottom : isSouth ? 1 - start.y : roomAbout(cy);
  // A corner follows the side that was pulled harder.
  const pulled = Math.abs(byX) >= Math.abs(byY * ratio) ? byX : byY * ratio;
  const w = fitting(start.w + pulled, ratio, roomX, roomY);
  const h = w / ratio;
  return within({
    x: isWest ? right - w : isEast ? start.x : cx - w / 2,
    y: isNorth ? bottom - h : isSouth ? start.y : cy - h / 2,
    w,
    h,
  });
}

/** How long a side can get that grows to both sides of `middle`. */
const roomAbout = (middle: number): number => 2 * Math.min(middle, 1 - middle);

/** The width nearest to `w` that has room, and its height too. */
function fitting(
  w: number,
  ratio: number,
  roomX: number,
  roomY: number,
): number {
  const min = Math.max(MIN_SIDE, MIN_SIDE * ratio);
  return Math.min(Math.max(w, min), roomX, roomY * ratio);
}

const clamp = (v: number, lo: number, hi: number): number =>
  Math.min(Math.max(v, lo), hi);

/** Without what rounding left beyond the picture, which the reducer refuses. */
function within({ x, y, w, h }: PanelCrop): PanelCrop {
  const [left, top] = [clamp(x, 0, 1), clamp(y, 0, 1)];
  return { x: left, y: top, w: Math.min(w, 1 - left), h: Math.min(h, 1 - top) };
}
