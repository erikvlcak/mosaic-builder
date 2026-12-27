import type { Panel } from "./panels";
import { byPlace, findPanelAt, newPanelId } from "./panels";

export interface CellCoord {
  row: number;
  col: number;
}
export interface Rect {
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
}

export type MergeCheck =
  | { ok: true; rect: Rect }
  | { ok: false; reason: string };

/** A merged panel can't be merged again, and merging a hidden one would show it. */
export function canBeMarked(p: Panel): boolean {
  return p.rowSpan === 1 && p.colSpan === 1 && p.hidden !== true;
}

/**
 * Validates that a selection of cell coords (a) contains at least 2 cells,
 * (b) forms a contiguous rectangle, (c) every cell maps to a 1×1 panel
 * (no merged panels inside the selection — user must unmerge first), and to
 * none that is hidden: merging would show it.
 */
export function canMergeSelection(
  panels: readonly Panel[],
  selection: readonly CellCoord[],
): MergeCheck {
  if (selection.length < 2)
    return { ok: false, reason: "select at least 2 cells" };

  let minRow = Infinity,
    maxRow = -Infinity,
    minCol = Infinity,
    maxCol = -Infinity;
  for (const c of selection) {
    if (c.row < minRow) minRow = c.row;
    if (c.row > maxRow) maxRow = c.row;
    if (c.col < minCol) minCol = c.col;
    if (c.col > maxCol) maxCol = c.col;
  }
  const rowSpan = maxRow - minRow + 1;
  const colSpan = maxCol - minCol + 1;
  if (rowSpan * colSpan !== selection.length) {
    return { ok: false, reason: "selection is not a filled rectangle" };
  }
  // Dedup check + coverage check.
  const seen = new Set<string>();
  for (const c of selection) {
    const k = `${c.row},${c.col}`;
    if (seen.has(k))
      return { ok: false, reason: "duplicate cell in selection" };
    seen.add(k);
    const p = findPanelAt(panels, c.row, c.col);
    if (p === null) return { ok: false, reason: "cell out of grid" };
    if (p.rowSpan !== 1 || p.colSpan !== 1) {
      return { ok: false, reason: "cell already in a merged panel" };
    }
    if (p.hidden === true) return { ok: false, reason: "panel is hidden" };
  }
  return {
    ok: true,
    rect: { row: minRow, col: minCol, rowSpan, colSpan },
  };
}

function isInside(p: Panel, rect: Rect): boolean {
  return (
    p.row >= rect.row &&
    p.col >= rect.col &&
    p.row + p.rowSpan <= rect.row + rect.rowSpan &&
    p.col + p.colSpan <= rect.col + rect.colSpan
  );
}

/** The panels in `rect` with an image, row by row. A merge keeps the first's. */
export function imagePanelsIn(panels: readonly Panel[], rect: Rect): Panel[] {
  return panels
    .filter((p) => p.imageId !== undefined && isInside(p, rect))
    .sort(byPlace);
}

/**
 * Replace every panel inside `rect` with one merged panel, which gets the first
 * image in there; the others are dropped. Which of them stay in the pool is for
 * `figureReducer` to decide.
 *
 * Pure: returns a new array; does not mutate input.
 */
export function mergePanels(panels: readonly Panel[], rect: Rect): Panel[] {
  const [first] = imagePanelsIn(panels, rect);
  const merged: Panel = {
    id: newPanelId(),
    row: rect.row,
    col: rect.col,
    rowSpan: rect.rowSpan,
    colSpan: rect.colSpan,
  };
  if (first?.imageId !== undefined) {
    merged.imageId = first.imageId;
    if (first.transform !== undefined) merged.transform = first.transform;
  }

  const out = panels.filter((p) => !isInside(p, rect));
  out.push(merged);
  out.sort(byPlace);
  return out;
}

/**
 * Replace one merged panel with rowSpan*colSpan 1x1 panels. The merged
 * panel's imageId (if any) goes to the top-left cell, and all of them stay
 * hidden if it was. No-op on a 1x1.
 */
export function unmergePanel(
  panels: readonly Panel[],
  panelId: string,
): Panel[] {
  const target = panels.find((p) => p.id === panelId);
  if (target === undefined) return panels as Panel[];
  if (target.rowSpan === 1 && target.colSpan === 1) return panels as Panel[];

  const out = panels.filter((p) => p.id !== panelId);
  for (let r = target.row; r < target.row + target.rowSpan; r++) {
    for (let c = target.col; c < target.col + target.colSpan; c++) {
      const p: Panel = {
        id: newPanelId(),
        row: r,
        col: c,
        rowSpan: 1,
        colSpan: 1,
      };
      if (
        r === target.row &&
        c === target.col &&
        target.imageId !== undefined
      ) {
        p.imageId = target.imageId;
        if (target.transform !== undefined) p.transform = target.transform;
      }
      if (target.hidden === true) p.hidden = true;
      out.push(p);
    }
  }
  out.sort(byPlace);
  return out;
}
