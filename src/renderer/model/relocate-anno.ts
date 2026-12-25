/**
 * Keeps annotations on their panel, and image-bound ones on their spot of the
 * image. The reducer runs both after every action, so no action has to know
 * which annotations it moves.
 */

import type { FigureState } from "./figure-state";
import { MIN_CANVAS_W, MIN_CANVAS_H } from "./figure-state";
import type { Annotation } from "./annotations";
import {
  computePanelRectMap,
  imageAnchorAt,
  rectContains,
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
 * `next` without the annotations of the panels it lost. A panel can get a new
 * id and keep its image, as in a merge: what is anchored to it goes along. What
 * was on any other panel that is gone goes with it, or it would pile up in the
 * .mosaic file, unseen. Without a `panelId`, an annotation belongs to the
 * figure and stays. Returns `next` itself when no panel is gone.
 */
export function followPanels(
  prev: FigureState,
  next: FigureState,
): FigureState {
  if (next.panels === prev.panels) return next;
  const kept = new Set(next.panels.map((p) => p.id));
  const gone = prev.panels.filter((p) => !kept.has(p.id));
  if (gone.length === 0) return next;

  let changed = false;
  const annotations = next.annotations.flatMap((a): Annotation[] => {
    if (a.panelId === undefined || kept.has(a.panelId)) return [a];
    changed = true;
    const imageId = gone.find((p) => p.id === a.panelId)?.imageId;
    if (imageId === undefined) return [];
    const heir = next.panels.find((p) => p.imageId === imageId);
    return heir === undefined ? [] : [{ ...a, panelId: heir.id }];
  });
  return changed ? { ...next, annotations } : next;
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
  const boundIds = new Set<string>();
  for (const { imageId } of next.annotations) {
    if (imageId !== undefined) boundIds.add(imageId);
  }
  if (boundIds.size === 0) return next;

  const before = placedImages(prev, boundIds);
  const after = placedImages(next, boundIds);
  let changed = false;
  const annotations: Annotation[] = [];
  for (const a of next.annotations) {
    const was = a.imageId === undefined ? undefined : before.get(a.imageId);
    const is = a.imageId === undefined ? undefined : after.get(a.imageId);
    if (is === undefined) {
      if (was === undefined) annotations.push(a);
      else changed = true;
      continue;
    }
    if (sameDrawing(was, is)) {
      annotations.push(a);
      continue;
    }
    const bound = was === undefined ? a : reboundWhereItStands(a, was);
    const moved = withImage(bound, is);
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

  const anchor = rectContains(rect, a.x, a.y)
    ? imageAnchorAt(rect, transform, width, height, a.x, a.y)
    : null;
  if (anchor === null) {
    const { imageId: _image, panelId: _panel, anchor: _anchor, ...free } = a;
    return free;
  }
  if (transform.fit !== "stretch") return a;
  return { ...a, anchor };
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
