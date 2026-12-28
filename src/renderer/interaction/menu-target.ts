/**
 * What the right-click menu knows about its object besides where it was
 * clicked. Pure, like the rest of the routing.
 */

import { cellKey, type FigureState } from "../model/figure-state";
import { LETTER_PREFIX, type StyledKind } from "../model/own-style";
import { cellsWithoutPanel } from "../model/panels";
import { imagesOf } from "../model/used-files";
import { computePanelRectMap, type PanelRect } from "../render/coords";
import { emptySelection, replaceSelection } from "../state/anno-selection";
import {
  annotationHit,
  annotationRect,
  isUserAnno,
  letterRects,
  panelMenuKind,
  type HitFigure,
} from "./figure-hit";
import type { MenuHits, MenuTarget } from "./intents";

/** What is selected on the canvas. Undo can leave ids in it that are gone. */
export interface CanvasSelection {
  panelId: string | null;
  /** Annotations, and letters as `letter:<panel id>`. */
  annotationIds: ReadonlySet<string>;
  /** Shift-clicked cells, as `cellKey`s. */
  cells: ReadonlySet<string>;
}

/** The selected annotations and letters that exist. */
export function selectedLabelIds(
  state: FigureState,
  selection: CanvasSelection,
): ReadonlySet<string> {
  return new Set(
    [...selection.annotationIds].filter(
      (id) => labelTarget(id, state) !== null,
    ),
  );
}

/** All of a kind that can be seen, and so can be clicked. */
export function shownIds(kind: StyledKind, hit: HitFigure): string[] {
  if (kind === "letter") return letterRects(hit).map(({ id }) => id);
  return hit.figure.annotations
    .filter(isUserAnno)
    .filter((a) => a.kind === kind && annotationRect(a, hit) !== null)
    .map(({ id }) => id);
}

/**
 * The selection as if the pointer were on it, so that Shift+F10 follows the
 * same precedence as a right-click.
 */
export function hitsOfSelection(
  state: FigureState,
  selection: CanvasSelection,
): MenuHits {
  const annotation = state.annotations.find((a) =>
    selection.annotationIds.has(a.id),
  );
  const letterPanelId = [...selection.annotationIds]
    .filter((id) => id.startsWith(LETTER_PREFIX))
    .map((id) => id.slice(LETTER_PREFIX.length))
    .find((panelId) => targetExists({ kind: "letter", panelId }, state));
  const [firstCell] = selection.cells;
  const panel =
    state.panels.find((p) => p.id === selection.panelId) ??
    state.panels.find((p) => cellKey(p.row, p.col) === firstCell);
  return {
    annotation: annotationHit(annotation),
    letterPanelId: letterPanelId ?? null,
    gutterStrip: false,
    panel:
      panel === undefined ? null : { id: panel.id, kind: panelMenuKind(panel) },
    gap: null,
    inFigure: false,
  };
}

/**
 * The selection once the menu of `target` opens (right-click menu, design D5):
 * the object alone, or all of a multiple selection it is part of.
 */
export function selectionFor(
  target: MenuTarget,
  state: FigureState,
  selection: CanvasSelection,
): CanvasSelection {
  const nothing: CanvasSelection = {
    panelId: null,
    annotationIds: emptySelection(),
    cells: new Set(),
  };
  switch (target.kind) {
    case "image":
    case "empty-panel":
    case "hidden-panel": {
      const { panelId } = target;
      const { cells } = selection;
      const isMarked = state.panels.some(
        (p) => p.id === panelId && cells.has(cellKey(p.row, p.col)),
      );
      return {
        ...nothing,
        panelId,
        cells: isMarked && cells.size > 1 ? cells : nothing.cells,
      };
    }
    case "text":
    case "symbol":
    case "scalebar":
      return {
        ...nothing,
        annotationIds: replaceSelection(target.annotationId),
      };
    case "annotations":
      return { ...nothing, annotationIds: selection.annotationIds };
    case "letter":
      return {
        ...nothing,
        annotationIds: replaceSelection(LETTER_PREFIX + target.panelId),
      };
    case "gap":
    case "gutter":
    case "pane":
    case "file":
    case "folder":
    case "other-image":
      return nothing;
  }
}

/** False once an Undo or a loaded project has taken the object away. */
export function targetExists(target: MenuTarget, state: FigureState): boolean {
  switch (target.kind) {
    case "image":
    case "empty-panel":
    case "hidden-panel":
      return state.panels.some(
        (p) => p.id === target.panelId && panelMenuKind(p) === target.kind,
      );
    case "gap":
      return cellsWithoutPanel(state.panels, state.rows, state.cols).some(
        ({ row, col }) => row === target.row && col === target.col,
      );
    case "text":
    case "symbol":
    case "scalebar":
      return state.annotations.some((a) => a.id === target.annotationId);
    case "annotations":
      return target.annotationIds.every(
        (id) => labelTarget(id, state) !== null,
      );
    case "letter":
      return (
        state.globalStyle.letters.enabled &&
        state.panels.some((p) => p.id === target.panelId && p.hidden !== true)
      );
    case "other-image":
      return imagesOf(state, target).length > 0;
    // The disk isn't in the state. An item for a file that has gone does
    // nothing.
    case "file":
    case "folder":
    case "gutter":
    case "pane":
      return true;
  }
}

/** The menu's target for one annotation or letter, or null when it is gone. */
export function labelTarget(id: string, state: FigureState): MenuTarget | null {
  if (id.startsWith(LETTER_PREFIX)) {
    const panelId = id.slice(LETTER_PREFIX.length);
    const letter: MenuTarget = { kind: "letter", panelId };
    return targetExists(letter, state) ? letter : null;
  }
  const annotation = state.annotations.find((a) => a.id === id);
  return annotation === undefined
    ? null
    : { kind: annotation.kind, annotationId: id };
}

/** The rect around the object in figure px, or null when it has no place. */
export function targetRect(
  target: MenuTarget,
  state: FigureState,
  hit: HitFigure,
): PanelRect | null {
  const rects = targetRects(target, state, hit);
  if (rects.length === 0) return null;
  const left = Math.min(...rects.map((r) => r.x));
  const right = Math.max(...rects.map((r) => r.x + r.w));
  const top = Math.min(...rects.map((r) => r.y));
  const bottom = Math.max(...rects.map((r) => r.y + r.h));
  return { x: left, y: top, w: right - left, h: bottom - top };
}

function targetRects(
  target: MenuTarget,
  state: FigureState,
  hit: HitFigure,
): PanelRect[] {
  const { widthPx, heightPx } = hit.figure.canvas;
  const annotationRects = (ids: readonly string[]): PanelRect[] =>
    hit.figure.annotations.flatMap((a) => {
      if (!isUserAnno(a) || !ids.includes(a.id)) return [];
      return annotationRect(a, hit) ?? [];
    });
  switch (target.kind) {
    case "image":
    case "empty-panel":
    case "hidden-panel": {
      const rects = computePanelRectMap(state, state.panels, widthPx, heightPx);
      const rect = rects[target.panelId];
      return rect === undefined ? [] : [rect];
    }
    case "text":
    case "symbol":
    case "scalebar":
      return annotationRects([target.annotationId]);
    case "annotations":
      return [
        ...annotationRects(target.annotationIds),
        ...letterRects(hit).filter((r) => target.annotationIds.includes(r.id)),
      ];
    case "letter":
      return letterRects(hit).filter((r) => r.panelId === target.panelId);
    case "gap":
    case "gutter":
    case "pane":
    case "file":
    case "folder":
    case "other-image":
      return [];
  }
}
