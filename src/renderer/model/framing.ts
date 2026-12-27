/**
 * How far a picture can be moved and zoomed in its panel. In `model/` because
 * the reducer keeps every picture inside these limits (`keepFramed`).
 */

import type { FigureState } from "./figure-state";
import { MIN_CANVAS_W, MIN_CANVAS_H } from "./figure-state";
import {
  computePanelRectMap,
  placedScale,
  rotatedImageDims,
  type PanelRect,
} from "./panel-geometry";
import type { Panel, PanelTransform } from "./panels";
import type { ImagePoolItem } from "./pool";

const MAX_ZOOM = 50;

export function clamp(v: number, lo: number, hi: number): number {
  if (lo > hi) return lo;
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Apply zoom limits per fit mode.
 *  - Stretch: zoom is locked to 1 (anisotropic fit; user zoom would muddle it).
 *  - Cover/Contain: zoom ≥ 1 (zooming further out would expose the gutter).
 */
export function clampZoom(zoom: number, fit: PanelTransform["fit"]): number {
  return fit === "stretch" ? 1 : clamp(zoom, 1, MAX_ZOOM);
}

/** How large the picture is drawn, or what a crop leaves of it, in figure px. */
function drawnSize(
  t: PanelTransform,
  panelW: number,
  panelH: number,
  imgW: number,
  imgH: number,
): { w: number; h: number } {
  const { w, h } = rotatedImageDims(
    imgW * (t.crop?.w ?? 1),
    imgH * (t.crop?.h ?? 1),
    t.rotation,
  );
  const { sx, sy } = placedScale(panelW, panelH, w, h, t);
  return { w: w * sx, h: h * sy };
}

/**
 * `t` within the limits of its fit, or `t` itself when it is.
 *  - Cover: the picture covers its panel.
 *  - Contain: the picture's middle stays in the panel. One that is zoomed in
 *    can go as far as its edge reaches the panel's middle, or else its corners
 *    could never be shown.
 */
export function snapTransform(
  t: PanelTransform,
  panelW: number,
  panelH: number,
  imgW: number,
  imgH: number,
): PanelTransform {
  const zoom = clampZoom(t.zoom, t.fit);
  const drawn = drawnSize({ ...t, zoom }, panelW, panelH, imgW, imgH);
  const limit = (drawnLength: number, panelLength: number): number => {
    if (t.fit === "stretch") return 0;
    return t.fit === "cover"
      ? Math.max(0, (drawnLength - panelLength) / 2)
      : Math.max(drawnLength, panelLength) / 2;
  };
  const xLimit = limit(drawn.w, panelW);
  const yLimit = limit(drawn.h, panelH);
  const panX = within(t.panX, xLimit);
  const panY = within(t.panY, yLimit);
  if (zoom === t.zoom && panX === t.panX && panY === t.panY) return t;
  return { ...t, zoom, panX, panY };
}

/** Without a limit's -0. */
function within(pan: number, limit: number): number {
  return limit === 0 ? 0 : clamp(pan, -limit, limit);
}

/**
 * `next` with every picture that `prev` drew differently brought back within
 * the limits of its panel. One whose panel or file got another size also keeps
 * the same spot in the middle, as far as they allow: its offset is in figure
 * px, so it grows and shrinks with the picture. Returns `next` itself when none
 * changes.
 */
export function keepFramed(prev: FigureState, next: FigureState): FigureState {
  if (
    next.panels === prev.panels &&
    next.layout === prev.layout &&
    next.gutterPx === prev.gutterPx &&
    next.outerGutter === prev.outerGutter &&
    next.pool === prev.pool
  ) {
    return next;
  }
  const before = rectsOf(prev);
  const after = rectsOf(next);
  let changed = false;
  const panels = next.panels.map((panel): Panel => {
    const is = placed(panel, next, after);
    const old = prev.panels.find((p) => p.imageId === panel.imageId);
    const was = old === undefined ? null : placed(old, prev, before);
    if (is === null || was === null || sameFrame(was, is)) return panel;
    const scaled = isMoved(was.t, is.t) ? is.t : withItsPan(was, is);
    const { rect, item } = is;
    const t = snapTransform(scaled, rect.w, rect.h, item.width, item.height);
    if (t === is.t) return panel;
    changed = true;
    return { ...panel, transform: t };
  });
  return changed ? { ...next, panels } : next;
}

interface Framed {
  t: PanelTransform;
  rect: PanelRect;
  item: ImagePoolItem;
}

/** Null for an empty panel. */
function placed(
  { id, imageId, transform }: Panel,
  s: FigureState,
  rects: Readonly<Record<string, PanelRect>>,
): Framed | null {
  if (imageId === undefined || transform === undefined) return null;
  const item = s.pool.find((p) => p.id === imageId);
  const rect = rects[id];
  if (item === undefined || rect === undefined) return null;
  return { t: transform, rect, item };
}

function rectsOf(s: FigureState): Readonly<Record<string, PanelRect>> {
  // In the editor's figure px, which the offset is stored in.
  return computePanelRectMap(s, s.panels, MIN_CANVAS_W, MIN_CANVAS_H);
}

/** Where the panel lies doesn't matter. */
function sameFrame(a: Framed, b: Framed): boolean {
  return (
    a.t === b.t &&
    a.rect.w === b.rect.w &&
    a.rect.h === b.rect.h &&
    a.item.width === b.item.width &&
    a.item.height === b.item.height
  );
}

/** Whether the action itself says where the picture goes. */
function isMoved(was: PanelTransform, is: PanelTransform): boolean {
  return (
    was.panX !== is.panX ||
    was.panY !== is.panY ||
    was.zoom !== is.zoom ||
    was.fit !== is.fit ||
    was.rotation !== is.rotation
  );
}

function withItsPan(was: Framed, is: Framed): PanelTransform {
  const sizeOf = ({ t, rect, item }: Framed): { w: number; h: number } =>
    drawnSize(t, rect.w, rect.h, item.width, item.height);
  const [from, to] = [sizeOf(was), sizeOf(is)];
  if (from.w === 0 || from.h === 0) return is.t;
  if (from.w === to.w && from.h === to.h) return is.t;
  return {
    ...is.t,
    panX: is.t.panX * (to.w / from.w),
    panY: is.t.panY * (to.h / from.h),
  };
}
