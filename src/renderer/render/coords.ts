import type { Figure, FigureGrid, HardCodedPanel } from "../model/types";
import type { PanelTransform } from "../model/panels";
import { uniformLayoutFor } from "../model/grid-layout";
import {
  baseScale,
  computePanelRectMap,
  rotatedImageDims,
  type PanelRect,
} from "../model/panel-geometry";

export {
  baseScale,
  computePanelRectMap,
  figureToSource,
  imageAnchorAt,
  placedScale,
  rectContains,
  rotatedImageDims,
  sourceToFigure,
  type PanelRect,
} from "../model/panel-geometry";

/**
 * Computes the integer pixel rectangle for each panel in figure.panels,
 * in the same order. When `figure.grid.outerGutter` is true, the gutter
 * is included on all four canvas edges; when false, panels reach the
 * canvas edge and only inter-panel gutters consume space.
 *
 * Internal gutters between merged-panel cells are absorbed into the
 * merged panel.
 *
 * Width remainder distribution: cells get floor(avail/cols); the panel
 * whose right edge sits on the grid's last column absorbs `wRemainder`,
 * so the right edge always lands on `widthPx - outerOffset`. Same for rows.
 */
export interface GridLayout {
  rows: number;
  cols: number;
  gutterPx: number;
  outerOffset: number;
  cellW: number;
  cellH: number;
  wRemainder: number;
  hRemainder: number;
}

/**
 * Pre-compute the per-cell metrics of a grid with equal rows and columns. It
 * knows no row or column weights: where a cell of the figure really lies is
 * `computeCellRects`.
 */
export function computeGridLayout(
  widthPx: number,
  heightPx: number,
  rows: number,
  cols: number,
  gutterPx: number,
  outerGutter: boolean,
): GridLayout {
  const outerOffset = outerGutter ? gutterPx : 0;
  const totalGuttersW = (outerGutter ? 2 : 0) + (cols - 1);
  const totalGuttersH = (outerGutter ? 2 : 0) + (rows - 1);
  const availW = widthPx - gutterPx * totalGuttersW;
  const availH = heightPx - gutterPx * totalGuttersH;
  const cellW = Math.floor(availW / cols);
  const cellH = Math.floor(availH / rows);
  const wRemainder = availW - cellW * cols;
  const hRemainder = availH - cellH * rows;
  return {
    rows,
    cols,
    gutterPx,
    outerOffset,
    cellW,
    cellH,
    wRemainder,
    hRemainder,
  };
}

/**
 * Compute the rect for a region spanning `(row, col)` through
 * `(row+rowSpan-1, col+colSpan-1)` against a cached `GridLayout`.
 * Width remainders are absorbed when the right/bottom edge of the rect
 * sits on the last column/row of the grid — same rule as `computePanelRects`.
 */
export function computeCellRect(
  layout: GridLayout,
  row: number,
  col: number,
  rowSpan = 1,
  colSpan = 1,
): PanelRect {
  const {
    rows,
    cols,
    gutterPx,
    outerOffset,
    cellW,
    cellH,
    wRemainder,
    hRemainder,
  } = layout;
  const lastCol = col + colSpan - 1;
  const lastRow = row + rowSpan - 1;
  const baseW = colSpan * cellW + (colSpan - 1) * gutterPx;
  const baseH = rowSpan * cellH + (rowSpan - 1) * gutterPx;
  const w = baseW + (lastCol === cols - 1 ? wRemainder : 0);
  const h = baseH + (lastRow === rows - 1 ? hRemainder : 0);
  const x = outerOffset + col * (cellW + gutterPx);
  const y = outerOffset + row * (cellH + gutterPx);
  return { x, y, w, h };
}

/**
 * The rect of every cell, by row, then column, whether a panel covers it or
 * not. A free layout has no row and column weights, so its cells are equal.
 */
export function computeCellRects(
  grid: FigureGrid,
  widthPx: number,
  heightPx: number,
): PanelRect[][] {
  const { rows, cols } = grid;
  const uniform =
    grid.layout?.kind === "free"
      ? { ...grid, layout: uniformLayoutFor(rows, cols) }
      : grid;
  const cells = Array.from({ length: rows }, (_, row) =>
    Array.from({ length: cols }, (_, col) => ({
      id: `${row},${col}`,
      row,
      col,
      rowSpan: 1,
      colSpan: 1,
    })),
  );
  const rects = computePanelRectMap(uniform, cells.flat(), widthPx, heightPx);
  return cells.map((line) => line.map((cell) => rects[cell.id]!));
}

export function computePanelRects(figure: Figure): PanelRect[] {
  const { widthPx, heightPx } = figure.canvas;
  const { rows, cols, gutterPx, layout } = figure.grid;

  // Hand-built fixtures without panelId fall back to the legacy cell-grid
  // path, preserving prior behavior.
  if (
    layout?.kind === "free" ||
    figure.panels.every((p) => p.panelId !== undefined)
  ) {
    const rects = computePanelRectMap(
      figure.grid,
      figure.panels.map((p) => ({
        id: p.panelId ?? "",
        row: p.row,
        col: p.col,
        rowSpan: p.rowSpan ?? 1,
        colSpan: p.colSpan ?? 1,
      })),
      widthPx,
      heightPx,
    );
    // Defensive only: a free layout missing a rect for an existing panel
    // shouldn't happen in production (the reducer keeps rects in sync).
    return figure.panels.map(
      (p) => rects[p.panelId ?? ""] ?? { x: 0, y: 0, w: 0, h: 0 },
    );
  }

  // Legacy fallback: hand-built fixtures without panelIds.
  const cellLayout = computeGridLayout(
    widthPx,
    heightPx,
    rows,
    cols,
    gutterPx,
    figure.grid.outerGutter ?? true,
  );
  return figure.panels.map(
    (p: HardCodedPanel): PanelRect =>
      computeCellRect(cellLayout, p.row, p.col, p.rowSpan ?? 1, p.colSpan ?? 1),
  );
}

const BROWSE_ZONE_W_RATIO = 0.7;
const BROWSE_ZONE_H_RATIO = 0.6;
const BROWSE_ZONE_MAX_W = 280;
const BROWSE_ZONE_MAX_H = 120;

/**
 * Hit rectangle for the click-to-browse affordance on an empty panel.
 * Proportional so it tracks panel size, but capped so a full-bleed panel
 * still leaves a wide border where a click selects and a drag pans.
 *
 * Single source of truth: GridCells positions its <button> from this, and
 * AnnotationInteractionLayer carves the matching backdrop hole from it. If
 * the two ever disagreed the button would silently stop receiving clicks.
 */
export function browseZoneRect(rect: PanelRect): PanelRect {
  const w = Math.min(rect.w * BROWSE_ZONE_W_RATIO, BROWSE_ZONE_MAX_W);
  const h = Math.min(rect.h * BROWSE_ZONE_H_RATIO, BROWSE_ZONE_MAX_H);
  return {
    x: rect.x + (rect.w - w) / 2,
    y: rect.y + (rect.h - h) / 2,
    w,
    h,
  };
}

// ---------------------------------------------------------------------------
// Per-panel transform math (M5). All pure; no DOM, no canvas, no React.
// All dimensions are in figure-canvas pixels unless noted otherwise.
// ---------------------------------------------------------------------------

export function clamp(v: number, lo: number, hi: number): number {
  if (lo > hi) return lo;
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Cover-mode clamp envelope (panel-local px). With S = baseScaleCover * zoom:
 *   panX ∈ [-(hx - pw), (hx - pw)], same for panY.
 * If the scaled image is smaller than the panel on an axis (impossible at
 * zoom ≥ 1 in Cover, but defensive), the legal range collapses to {0}.
 */
export function clampCoverPan(
  panX: number,
  panY: number,
  panelW: number,
  panelH: number,
  rotImgW: number,
  rotImgH: number,
  zoom: number,
): { panX: number; panY: number } {
  const S = Math.max(panelW / rotImgW, panelH / rotImgH) * zoom;
  const hx = (rotImgW * S) / 2;
  const hy = (rotImgH * S) / 2;
  const pw = panelW / 2;
  const ph = panelH / 2;
  const xLimit = Math.max(0, hx - pw);
  const yLimit = Math.max(0, hy - ph);
  return {
    panX: clamp(panX, -xLimit, xLimit),
    panY: clamp(panY, -yLimit, yLimit),
  };
}

/**
 * Apply zoom limits per fit mode.
 *  - Stretch: zoom is locked to 1 (anisotropic fit; user zoom would muddle it).
 *  - Cover/Contain: zoom ≥ 1 (zooming further out would expose the gutter).
 *  - Cap at 50 to avoid runaway pinch math; revisit in M6.
 */
export function clampZoom(zoom: number, fit: PanelTransform["fit"]): number {
  if (fit === "stretch") return 1;
  return clamp(zoom, 1, 50);
}

/**
 * Snap a transform back into the legal envelope for its fit mode. Called
 * by the input layer before dispatching, and any time fit/rotation
 * changes such that a previously-legal transform might violate clamps.
 */
export function snapTransform(
  t: PanelTransform,
  panelW: number,
  panelH: number,
  imgW: number,
  imgH: number,
): PanelTransform {
  const { w: rw, h: rh } = rotatedImageDims(imgW, imgH, t.rotation);
  if (t.fit === "stretch") {
    return { ...t, zoom: 1, panX: 0, panY: 0 };
  }
  const zoom = clampZoom(t.zoom, t.fit);
  if (t.fit === "contain") {
    return { ...t, zoom };
  }
  const { panX, panY } = clampCoverPan(
    t.panX,
    t.panY,
    panelW,
    panelH,
    rw,
    rh,
    zoom,
  );
  return { ...t, zoom, panX, panY };
}

/**
 * Effective panel scale = zoom × base-scale (isotropic). For Contain and
 * Cover, this is the same scalar baseScale uses internally. For Stretch
 * (which has anisotropic sx/sy), we collapse to min(sx, sy) × zoom — the
 * scale bar on a stretched image is intentionally best-effort.
 */
export function effectivePanelScale(
  t: PanelTransform,
  panelW: number,
  panelH: number,
  rotImgW: number,
  rotImgH: number,
): number {
  if (t.fit === "stretch") {
    return Math.min(panelW / rotImgW, panelH / rotImgH) * t.zoom;
  }
  const bs = baseScale(panelW, panelH, rotImgW, rotImgH, t.fit);
  // Contain/Cover return scalar; the type union is widened for Stretch.
  const scalar = typeof bs === "number" ? bs : Math.min(bs.sx, bs.sy);
  return scalar * t.zoom;
}

/**
 * Compute the pan that keeps `cursorLocal` (in panel-local px, origin at
 * panel center) under the cursor after zooming from `t.zoom` to `newZoom`.
 *
 * Derivation: the on-screen position of a point P (panel-local) is
 *     screen(P) = pan + P * (zoom / zoom₀_for_baseline)
 * but for cursor-pivot zoom we treat the panel-local screen point itself:
 *     screen = pan + (screen - pan_old) * (newZoom / oldZoom)
 * Solving for pan with screen == cursorLocal:
 *     pan = cursorLocal - (cursorLocal - pan_old) * (newZoom / oldZoom)
 */
export function panForCursorZoom(
  t: PanelTransform,
  cursorLocalX: number,
  cursorLocalY: number,
  newZoom: number,
): { panX: number; panY: number } {
  if (t.zoom === 0) return { panX: t.panX, panY: t.panY };
  const ratio = newZoom / t.zoom;
  return {
    panX: cursorLocalX - (cursorLocalX - t.panX) * ratio,
    panY: cursorLocalY - (cursorLocalY - t.panY) * ratio,
  };
}
