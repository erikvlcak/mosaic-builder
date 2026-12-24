import type { ImagePoolItem } from "./pool";
import type { Annotation } from "./annotations";

/**
 * The subset of the pool that is actually placed in a panel. Canvas sizing
 * and export resolution derive from these only — an image sitting unplaced
 * in the tray must not grow the canvas (which the user reads as the canvas
 * "expanding for no reason"). Once dragged into a panel it counts, and the
 * canvas resizes then. `placedIds` is the set of panel imageIds.
 */
export function placedPoolImages(
  pool: readonly ImagePoolItem[],
  placedIds: ReadonlySet<string>,
): ImagePoolItem[] {
  return pool.filter((item) => placedIds.has(item.id));
}

/**
 * Scale every annotation's figure-pixel coordinates by (sx, sy). Used
 * when the canvas pixel dims change so on-screen positions stay anchored.
 *
 * - text: x, y
 * - symbol: x, y
 * - scalebar: nothing (corner-anchored, lengthValue is in real-world units)
 *
 * sizePt, sizePx, rotationDeg, strokeWidthPx are intentionally left alone
 * — they are visual sizes, not figure coordinates. Returns the same
 * reference when sx === 1 && sy === 1 to avoid no-op state churn.
 */
export function scaleAnnotations(
  annotations: readonly Annotation[],
  sx: number,
  sy: number,
): Annotation[] {
  if (sx === 1 && sy === 1) return annotations as Annotation[];
  return annotations.map((a): Annotation => {
    if (a.kind === "text") {
      return { ...a, x: a.x * sx, y: a.y * sy };
    }
    if (a.kind === "symbol") {
      return { ...a, x: a.x * sx, y: a.y * sy };
    }
    // scalebar — nothing positional to scale.
    return a;
  });
}
