/**
 * Keeps image-bound annotations on their spot of the image. The reducer runs
 * it after every action, so no action has to know which annotations it moves.
 */

import type { FigureState } from "./figure-state";
import { MIN_CANVAS_W, MIN_CANVAS_H } from "./figure-state";
import type { Annotation } from "./annotations";
import {
  computePanelRectMap,
  figureToSource,
  sourceToFigure,
  type PanelRect,
} from "./panel-geometry";
import type { PanelTransform } from "./panels";

/** All that decides where a point of an image is drawn. */
interface PlacedImage {
  panelId: string;
  rect: PanelRect;
  transform: PanelTransform;
  width: number;
  height: number;
}

/**
 * `next` with the annotations of every image that it draws differently than
 * `prev` moved along, and those of an image it no longer shows dropped. The
 * others stay where they are, even off their spot, as in a file saved before
 * annotations followed every change. Returns `next` itself when none moves.
 */
export function followImages(
  prev: FigureState,
  next: FigureState,
): FigureState {
  if (
    next.panels === prev.panels &&
    next.layout === prev.layout &&
    next.gutterPx === prev.gutterPx &&
    next.outerGutter === prev.outerGutter &&
    next.pool === prev.pool
  ) {
    return next;
  }
  const bound = new Set<string>();
  for (const { imageId } of next.annotations) {
    if (imageId !== undefined) bound.add(imageId);
  }
  if (bound.size === 0) return next;

  const before = placedImages(prev, bound);
  const after = placedImages(next, bound);
  let changed = false;
  const annotations: Annotation[] = [];
  for (const a of next.annotations) {
    const was = a.imageId === undefined ? undefined : before.get(a.imageId);
    const is = a.imageId === undefined ? undefined : after.get(a.imageId);
    if (was !== undefined && is === undefined) {
      changed = true;
      continue;
    }
    const moved =
      is === undefined || sameDrawing(was, is)
        ? a
        : withImage(was === undefined ? a : reboundWhereItStands(a, was), is);
    if (moved !== a) changed = true;
    annotations.push(moved);
  }
  return changed ? { ...next, annotations } : next;
}

/** In the editor's figure px, which annotations are stored in. */
function placedImages(
  s: FigureState,
  imageIds: ReadonlySet<string>,
): Map<string, PlacedImage> {
  const rects = computePanelRectMap(s, s.panels, MIN_CANVAS_W, MIN_CANVAS_H);
  const out = new Map<string, PlacedImage>();
  for (const { id, imageId, transform } of s.panels) {
    if (imageId === undefined || !imageIds.has(imageId)) continue;
    const image = s.pool.find((p) => p.id === imageId);
    const rect = rects[id];
    if (image === undefined || rect === undefined || transform === undefined) {
      continue;
    }
    const { width, height } = image;
    out.set(imageId, { panelId: id, rect, transform, width, height });
  }
  return out;
}

function sameDrawing(a: PlacedImage | undefined, b: PlacedImage): boolean {
  return (
    a !== undefined &&
    a.panelId === b.panelId &&
    a.transform === b.transform &&
    a.width === b.width &&
    a.height === b.height &&
    a.rect.x === b.rect.x &&
    a.rect.y === b.rect.y &&
    a.rect.w === b.rect.w &&
    a.rect.h === b.rect.h
  );
}

/**
 * `a` with the binding that fits the place where the user sees it. Only files
 * saved before annotations followed every change have any that don't fit:
 * - dragged off its image, it kept the image, and would jump back to it;
 * - on a stretched image, its anchor came from one scale for both axes.
 * One that is off its spot for another reason goes back there.
 */
function reboundWhereItStands(a: Annotation, image: PlacedImage): Annotation {
  if (a.kind === "scalebar" || a.anchor === undefined) return a;
  const { rect, transform, width, height } = image;
  const spot = withImage(a, image) as typeof a;
  if (Math.hypot(spot.x - a.x, spot.y - a.y) < 0.01) return a;

  const inPanel =
    a.x >= rect.x &&
    a.x <= rect.x + rect.w &&
    a.y >= rect.y &&
    a.y <= rect.y + rect.h;
  const at = inPanel
    ? figureToSource(rect, transform, width, height, a.x, a.y)
    : null;
  if (at === null) {
    const { imageId: _image, panelId: _panel, anchor: _anchor, ...free } = a;
    return free;
  }
  if (transform.fit !== "stretch") return a;
  return { ...a, anchor: { imgU: at.sx / width, imgV: at.sy / height } };
}

/**
 * A symbol keeps its size and its angle: turning the image does not turn it.
 * A scale bar has a corner instead of a point, so it only changes panels.
 */
function withImage(a: Annotation, image: PlacedImage): Annotation {
  const { panelId, rect, transform, width, height } = image;
  if (a.kind === "scalebar") {
    return a.panelId === panelId ? a : { ...a, panelId };
  }
  if (a.anchor === undefined) return a;
  const { fx: x, fy: y } = sourceToFigure(
    rect,
    transform,
    width,
    height,
    a.anchor.imgU * width,
    a.anchor.imgV * height,
  );
  if (a.x === x && a.y === y && a.panelId === panelId) return a;
  return { ...a, x, y, panelId };
}
