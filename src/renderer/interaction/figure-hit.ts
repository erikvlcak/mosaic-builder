/**
 * What the figure has at a point, in figure px. Pure: the annotation layer
 * and the right-click menu take their answers from here, so an object is
 * clicked where it is drawn (right-click menu, design D25 and D26).
 */

import type { ImageAnchor } from "../model/annotations";
import type { FigureState } from "../model/figure-state";
import type { Corner } from "../model/global-style";
import { cellsWithoutPanel, panelCovers, type Panel } from "../model/panels";
import type { ImagePoolItem } from "../model/pool";
import type { Figure, ResolvedAnnotation } from "../model/types";
import {
  computeCellRects,
  computePanelRectMap,
  computePanelRects,
  imageAnchorAt,
  rectContains,
  type PanelRect,
} from "../render/coords";
import {
  isBarTooLong,
  placeScaleBar,
  visiblePicture,
} from "../render/scalebar";
import { lineHeight, textLines } from "../render/text-lines";
import type { MenuHits, PanelMenuKind } from "./intents";

/**
 * User-facing annotation kinds in their RESOLVED shape (as carried by
 * Figure.annotations). Excludes the derived "letter" kind.
 */
export type UserAnno = Exclude<ResolvedAnnotation, { kind: "letter" }>;

export function isUserAnno(a: ResolvedAnnotation): a is UserAnno {
  return a.kind !== "letter";
}

/** The figure as drawn. Hidden panels are in none of its parts. */
export interface HitFigure {
  figure: Figure;
  panelRectsById: ReadonlyMap<string, PanelRect>;
  imagesById: ReadonlyMap<string, ImagePoolItem>;
}

export interface ImageContext {
  imageId: string;
  panel: Extract<Figure["panels"][number], { kind: "image" }>;
  panelRect: PanelRect;
  image: ImagePoolItem;
}

export type LetterRect = PanelRect & { id: string; panelId: string };

export type GridHit =
  | { kind: "panel"; panelId: string }
  | { kind: "gap"; row: number; col: number };

/** Where a boundary between two rows or two columns can be dragged. */
export interface GutterStrip {
  axis: "row" | "col";
  /** The boundary lies between this row or column and the next one. */
  index: number;
  rect: PanelRect;
  /** The extent and the weight of both together, which a drag divides. */
  pairStart: number;
  pairSize: number;
  pairWeight: number;
}

// The least size of an annotation's rect in figure px, and of the area it is
// clicked in in CSS px, so that a small one can be clicked at any zoom.
const MIN_HIT_PX = 8;

// In figure px, however thin the gutter is, so that it can be grabbed.
export const GUTTER_STRIP_PX = 12;

// Text is not measured: a character is about 0.6 of the size wide.
function textWidth(text: string, sizePx: number): number {
  return text.length * sizePx * 0.6;
}

/**
 * The visible panel at a point. The panels of an old free layout can overlap,
 * and the last one is drawn on top.
 */
export function panelAt(
  panelRectsById: ReadonlyMap<string, PanelRect>,
  fx: number,
  fy: number,
): string | null {
  let hit: string | null = null;
  for (const [id, r] of panelRectsById) {
    if (rectContains(r, fx, fy)) hit = id;
  }
  return hit;
}

/**
 * If `(fx, fy)` lands inside an image-bearing panel, return the image's
 * pool entry + the panel rect + the panel's transform — so creation
 * handlers can derive `imgU/imgV` anchors via `anchorFromFigure`. Returns
 * null when the point is in the figure margin, on an empty/hidden panel,
 * or on a panel without an image.
 */
export function imageContextAt(
  fx: number,
  fy: number,
  hit: HitFigure,
): ImageContext | null {
  const panelId = panelAt(hit.panelRectsById, fx, fy);
  return panelId === null ? null : imageContextOf(panelId, hit);
}

/**
 * Given a figure-px point inside an image-bearing panel, return the
 * normalized image anchor (imgU, imgV in 0..1 source-image space). Null
 * when the point lies outside the source image (e.g. Contain-mode
 * letterbox click).
 */
export function anchorFromFigure(
  fx: number,
  fy: number,
  ctx: ImageContext,
): ImageAnchor | null {
  return imageAnchorAt(
    ctx.panelRect,
    ctx.panel.transform,
    ctx.image.width,
    ctx.image.height,
    fx,
    fy,
  );
}

type ResolvedBar = Extract<UserAnno, { kind: "scalebar" }>;

export function hitFigureOf(
  figure: Figure,
  imagesById: Map<string, ImagePoolItem>,
): HitFigure {
  const rects = computePanelRects(figure);
  const panelRectsById = new Map<string, PanelRect>();
  figure.panels.forEach(({ panelId }, i) => {
    const rect = rects[i];
    if (panelId !== undefined && rect !== undefined) {
      panelRectsById.set(panelId, rect);
    }
  });
  return { figure, panelRectsById, imagesById };
}

/** The image that a panel shows, or null when it shows none. */
export function imageContextOf(
  panelId: string,
  { figure, panelRectsById, imagesById }: HitFigure,
): ImageContext | null {
  const panel = figure.panels.find((p) => p.panelId === panelId);
  const panelRect = panelRectsById.get(panelId);
  if (panel?.kind !== "image" || panelRect === undefined) return null;
  const image = imagesById.get(panel.imageId);
  if (image === undefined) return null;
  return { imageId: panel.imageId, panel, panelRect, image };
}

/** The bars that are longer than the picture they lie on. */
export function barsTooLong(
  hit: HitFigure,
): { bar: ResolvedBar; image: ImagePoolItem }[] {
  return hit.figure.annotations.flatMap((bar) => {
    if (bar.kind !== "scalebar") return [];
    const ctx = imageContextOf(bar.panelId, hit);
    if (ctx === null) return [];
    const { panel, panelRect, image } = ctx;
    return isBarTooLong(bar, panelRect, panel.transform, image)
      ? [{ bar, image }]
      : [];
  });
}

/**
 * The corner of the picture that a scale bar is nearest to once it is moved by
 * `(dx, dy)` figure px, or null for one that isn't drawn.
 */
export function nearestCorner(
  bar: ResolvedBar,
  dx: number,
  dy: number,
  hit: HitFigure,
): Corner | null {
  const rect = scaleBarHitRect(bar, hit);
  const ctx = imageContextOf(bar.panelId, hit);
  if (rect === null || ctx === null) return null;
  const { panel, panelRect, image } = ctx;
  const picture = visiblePicture(panelRect, panel.transform, image);
  if (picture === null) return null;
  const isLeft = rect.x + rect.w / 2 + dx < picture.x + picture.w / 2;
  const isTop = rect.y + rect.h / 2 + dy < picture.y + picture.h / 2;
  return `${isTop ? "t" : "b"}${isLeft ? "l" : "r"}`;
}

/** The drawn bar with its label, or null when no bar is drawn. */
function scaleBarHitRect(a: ResolvedBar, hit: HitFigure): PanelRect | null {
  const ctx = imageContextOf(a.panelId, hit);
  if (ctx === null) return null;
  const { panel, panelRect, image } = ctx;
  const style = hit.figure.globalStyle.scalebar;
  const placed = placeScaleBar(
    a,
    style,
    panelRect,
    panel.transform,
    image,
    (text) => textWidth(text, style.sizePt),
  );
  if (placed === null) return null;

  const { rect, label } = placed;
  let { x: left, y: top } = rect;
  let right = rect.x + rect.w;
  let bottom = rect.y + rect.h;
  if (label !== null) {
    const half = textWidth(label.text, style.sizePt) / 2;
    const labelTop = label.y - style.sizePt;
    left = Math.min(left, label.x - half);
    right = Math.max(right, label.x + half);
    top = Math.min(top, labelTop);
    bottom = Math.max(bottom, labelTop + lineHeight(style.sizePt));
  }
  const w = Math.max(MIN_HIT_PX, right - left);
  const h = Math.max(MIN_HIT_PX, bottom - top);
  return { x: (left + right - w) / 2, y: (top + bottom - h) / 2, w, h };
}

/**
 * The rect an annotation is outlined and aligned by. A text's size is
 * an estimate; a symbol's rect ignores its rotation. Null for a scale bar that
 * isn't drawn.
 */
export function annotationRect(a: UserAnno, hit: HitFigure): PanelRect | null {
  switch (a.kind) {
    case "text": {
      const lines = textLines(a.text);
      const widths = lines.map((line) => textWidth(line, a.sizePt));
      return {
        x: a.x,
        y: a.y,
        w: Math.max(MIN_HIT_PX, ...widths),
        h: lines.length * lineHeight(a.sizePt),
      };
    }
    case "symbol": {
      const half = a.sizePx / 2;
      return { x: a.x - half, y: a.y - half, w: a.sizePx, h: a.sizePx };
    }
    case "scalebar":
      return scaleBarHitRect(a, hit);
  }
}

/**
 * The letters' rects, none while letters are off. The corner and the padding
 * match `drawLetter`; the size is the same estimate as for a text.
 */
export function letterRects({
  figure,
  panelRectsById,
}: HitFigure): LetterRect[] {
  const { enabled, corner, paddingPx, sizePt } = figure.globalStyle.letters;
  if (!enabled) return [];
  return figure.annotations.flatMap((a): LetterRect[] => {
    if (a.kind !== "letter") return [];
    const rect = panelRectsById.get(a.panelId);
    if (rect === undefined) return [];
    const sizePx = figure.letterOverrides?.[a.panelId]?.style?.sizePt ?? sizePt;
    const w = Math.max(MIN_HIT_PX, textWidth(a.text, sizePx));
    const h = lineHeight(sizePx);
    const atLeft = corner === "tl" || corner === "bl";
    const atTop = corner === "tl" || corner === "tr";
    return [
      {
        id: a.id,
        panelId: a.panelId,
        x: atLeft ? rect.x + paddingPx : rect.x + rect.w - paddingPx - w,
        y: atTop ? rect.y + paddingPx : rect.y + rect.h - paddingPx - h,
        w,
        h,
      },
    ];
  });
}

/** Where the annotations and letters are clicked, each in paint order. */
export interface ClickAreas {
  letters: LetterRect[];
  annotations: { annotation: UserAnno; rect: PanelRect }[];
}

/**
 * The one source for a left-click and a right-click, so that both find the
 * same object at every zoom. The letters are painted below the annotations.
 */
export function clickAreas(
  hit: HitFigure,
  figurePxPerCssPx: number,
): ClickAreas {
  const min = MIN_HIT_PX * figurePxPerCssPx;
  // To the right and down. The selection outlines are drawn from these too.
  const grown = <R extends PanelRect>(r: R): R => ({
    ...r,
    w: Math.max(min, r.w),
    h: Math.max(min, r.h),
  });
  return {
    letters: letterRects(hit).map(grown),
    annotations: hit.figure.annotations
      .filter(isUserAnno)
      .sort((a, b) => a.z - b.z)
      .flatMap((annotation) => {
        const rect = annotationRect(annotation, hit);
        return rect === null ? [] : [{ annotation, rect: grown(rect) }];
      }),
  };
}

/**
 * The panel or gap at a point. It reads the state, not the drawn figure,
 * which has no hidden panels: their cells would pass for gaps. Null on a
 * gutter.
 */
export function gridHitAt(
  state: FigureState,
  widthPx: number,
  heightPx: number,
  fx: number,
  fy: number,
): GridHit | null {
  const rects = computePanelRectMap(state, state.panels, widthPx, heightPx);
  // Drawn on top: the last one, as in `panelAt`.
  const panel = [...state.panels].reverse().find((p) => {
    const rect = rects[p.id];
    return rect !== undefined && rectContains(rect, fx, fy);
  });
  if (panel !== undefined) return { kind: "panel", panelId: panel.id };

  const cells = computeCellRects(state, widthPx, heightPx);
  const gap = cellsWithoutPanel(state.panels, state.rows, state.cols).find(
    ({ row, col }) => rectContains(cells[row]![col]!, fx, fy),
  );
  return gap === undefined ? null : { kind: "gap", ...gap };
}

/** The runs of neighbouring rows (or columns) that `isOpen` accepts. */
function openRuns(
  count: number,
  isOpen: (track: number) => boolean,
): { first: number; last: number }[] {
  const runs: { first: number; last: number }[] = [];
  for (let i = 0; i < count; i++) {
    if (!isOpen(i)) continue;
    const run = runs.at(-1);
    if (run?.last === i - 1) run.last = i;
    else runs.push({ first: i, last: i });
  }
  return runs;
}

/**
 * The strips that resize two neighbouring rows or columns. A strip leaves out
 * the panels merged across its boundary: there is no gutter inside them, and
 * a click there is for the panel. None in a free layout, which has no weights.
 */
export function gutterStrips(
  state: FigureState,
  widthPx: number,
  heightPx: number,
): GutterStrip[] {
  if (state.layout.kind !== "uniform") return [];
  const { panels } = state;
  const { colWeights, rowWeights } = state.layout;
  const cells = computeCellRects(state, widthPx, heightPx);
  const cols = cells[0]!.map(({ x, w }) => ({ start: x, end: x + w }));
  const rows = cells.map(([cell]) => ({
    start: cell!.y,
    end: cell!.y + cell!.h,
  }));

  const stripsBetween = (
    axis: GutterStrip["axis"],
    tracks: typeof cols,
    weights: readonly number[],
    crossTracks: typeof cols,
  ): GutterStrip[] => {
    const covers = (p: Panel, track: number, cross: number): boolean =>
      axis === "col"
        ? panelCovers(p, cross, track)
        : panelCovers(p, track, cross);
    return tracks.slice(0, -1).flatMap((before, index) => {
      const after = tracks[index + 1]!;
      const across = (before.end + after.start) / 2 - GUTTER_STRIP_PX / 2;
      const isOpen = (cross: number): boolean =>
        !panels.some(
          (p) => covers(p, index, cross) && covers(p, index + 1, cross),
        );
      return openRuns(crossTracks.length, isOpen).map(({ first, last }) => {
        const along = crossTracks[first]!.start;
        const length = crossTracks[last]!.end - along;
        return {
          axis,
          index,
          rect:
            axis === "col"
              ? { x: across, y: along, w: GUTTER_STRIP_PX, h: length }
              : { x: along, y: across, w: length, h: GUTTER_STRIP_PX },
          pairStart: before.start,
          pairSize: after.end - before.start,
          pairWeight: weights[index]! + weights[index + 1]!,
        };
      });
    });
  };

  return [
    ...stripsBetween("col", cols, colWeights, rows),
    ...stripsBetween("row", rows, rowWeights, cols),
  ];
}

export function onGutterStrip(
  state: FigureState,
  widthPx: number,
  heightPx: number,
  fx: number,
  fy: number,
): boolean {
  return gutterStrips(state, widthPx, heightPx).some(({ rect }) =>
    rectContains(rect, fx, fy),
  );
}

export function panelMenuKind(panel: Panel): PanelMenuKind {
  if (panel.hidden === true) return "hidden-panel";
  return panel.imageId !== undefined ? "image" : "empty-panel";
}

export function annotationHit(
  a: Pick<UserAnno, "id" | "kind"> | undefined,
): MenuHits["annotation"] {
  return a === undefined ? null : { id: a.id, kind: a.kind };
}

/** Everything a right-click at a point could be about. */
export function menuHitsAt(
  state: FigureState,
  hit: HitFigure,
  fx: number,
  fy: number,
  figurePxPerCssPx: number,
): MenuHits {
  const { widthPx, heightPx } = hit.figure.canvas;
  const inGrid = gridHitAt(state, widthPx, heightPx, fx, fy);
  const panel =
    inGrid?.kind === "panel"
      ? state.panels.find((p) => p.id === inGrid.panelId)
      : undefined;
  const { letters, annotations } = clickAreas(hit, figurePxPerCssPx);
  const letter = letters.reverse().find((r) => rectContains(r, fx, fy));
  const annotation = annotations
    .reverse()
    .find(({ rect }) => rectContains(rect, fx, fy))?.annotation;
  return {
    annotation: annotationHit(annotation),
    letterPanelId: letter?.panelId ?? null,
    gutterStrip: onGutterStrip(state, widthPx, heightPx, fx, fy),
    panel:
      panel === undefined ? null : { id: panel.id, kind: panelMenuKind(panel) },
    gap: inGrid?.kind === "gap" ? { row: inGrid.row, col: inGrid.col } : null,
    inFigure: rectContains({ x: 0, y: 0, w: widthPx, h: heightPx }, fx, fy),
  };
}
