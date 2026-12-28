/**
 * THE routing table. Every global gesture owner resolves its intent here;
 * precedence is written once, in order, instead of emerging from listener
 * registration order and `e.defaultPrevented` handshakes:
 *
 *   1. Outside the canvas pane → native (the side panels scroll normally).
 *   2. Space / middle button → viewport pan (the hand tool wins over
 *      everything, including object drags).
 *   3. Frame mode → gestures retarget onto the framed image, regardless
 *      of which pixel the cursor is over inside the pane.
 *   4. Hit-test: interactive object → its local handler; placed panel →
 *      native HTML5 drag; anything else → viewport pan.
 *
 * A press that opens a menu starts none of these; `resolveContextMenu`
 * decides what the menu is about.
 *
 * Pure functions only — no DOM types — so the table is unit-testable in
 * the node environment.
 */

import { LETTER_PREFIX } from "../model/own-style";
import type {
  MenuHits,
  MenuTarget,
  PointerHit,
  PointerIntent,
  WheelIntent,
} from "./intents";

export function resolveWheel(input: {
  frameMode: boolean;
  /** ⌘/Ctrl held, or a trackpad pinch (which arrives as ctrlKey+wheel). */
  zoomModifier: boolean;
  overCanvasPane: boolean;
}): WheelIntent {
  if (!input.overCanvasPane) return "native";
  if (input.zoomModifier) return input.frameMode ? "zoom-image" : "zoom-view";
  return input.frameMode ? "pan-image" : "pan-view";
}

export function resolvePointerDown(input: {
  frameMode: boolean;
  spaceHeld: boolean;
  /** PointerEvent.button: 0 = left, 1 = middle, 2 = right. */
  button: number;
  /** The press opens a menu (`isMenuPress`); on a Mac it can be button 0. */
  menuPress?: boolean;
  /** A placement tool places on a framed picture too. */
  toolArmed?: boolean;
  hit: PointerHit;
}): PointerIntent {
  if (input.menuPress === true) return "click-through";
  if (input.button === 1) return "pan-view";
  if (input.button !== 0) return "click-through";
  if (input.spaceHeld) return "pan-view";
  if (input.frameMode) {
    return input.toolArmed === true ? "object-drag-passthrough" : "frame-drag";
  }
  switch (input.hit) {
    case "interactive":
      return "object-drag-passthrough";
    case "placed-panel":
      return "native-dnd";
    case "background":
      return "pan-view";
  }
}

export type EscapeIntent =
  | "disarm-tool"
  | "exit-frame"
  | "clear-selections"
  | "none";

/**
 * Esc unwinds ONE level per press. Modals, the inline text editor, and
 * the scale-bar popover consume Esc locally before it reaches the global
 * handler; this resolves the remaining order: armed placement tool →
 * Frame mode → selections (all) → nothing.
 */
export function resolveEscape(input: {
  frameMode: boolean;
  toolArmed: boolean;
  hasSelection: boolean;
}): EscapeIntent {
  if (input.toolArmed) return "disarm-tool";
  if (input.frameMode) return "exit-frame";
  if (input.hasSelection) return "clear-selections";
  return "none";
}

/**
 * What a right-click opens the menu of (right-click menu, design D6, D7).
 * Frame mode comes first, wherever the pointer is; then the topmost object.
 * Letters come after the annotations because they are painted below them, and
 * a gutter's strip before the panels because it lies over their edges.
 */
export function resolveContextMenu(input: {
  framedPanelId: string | null;
  /** Letters too, as `letter:<panel id>`. */
  selectedAnnotationIds: ReadonlySet<string>;
  hits: MenuHits;
}): MenuTarget {
  const { framedPanelId, selectedAnnotationIds: selected, hits } = input;
  if (framedPanelId !== null) return { kind: "image", panelId: framedPanelId };
  const isOneOfSeveral = (id: string): boolean =>
    selected.size > 1 && selected.has(id);
  if (hits.annotation !== null) {
    const { id, kind } = hits.annotation;
    return isOneOfSeveral(id)
      ? { kind: "annotations", annotationIds: [...selected] }
      : { kind, annotationId: id };
  }
  if (hits.letterPanelId !== null) {
    const panelId = hits.letterPanelId;
    return isOneOfSeveral(LETTER_PREFIX + panelId)
      ? { kind: "annotations", annotationIds: [...selected] }
      : { kind: "letter", panelId };
  }
  if (hits.gutterStrip) return { kind: "gutter" };
  if (hits.panel !== null) {
    return { kind: hits.panel.kind, panelId: hits.panel.id };
  }
  if (hits.gap !== null) return { kind: "gap", ...hits.gap };
  // Wide gutters, the outer margin, and every gutter of a free layout.
  return { kind: hits.inFigure ? "gutter" : "pane" };
}

/**
 * Normalize a wheel event into 2-D pan deltas. Line-mode deltas
 * (deltaMode === 1, mice on Firefox/Windows) are scaled ×16 to
 * approximate pixels; `Shift`+wheel turns a mouse's vertical-only wheel
 * horizontal (trackpads already pan 2-D via deltaX, so the swap only
 * applies when deltaX is zero).
 */
export function normalizeWheelPan(e: {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  shiftKey: boolean;
}): { dx: number; dy: number } {
  const k = e.deltaMode === 1 ? 16 : 1;
  let dx = e.deltaX * k;
  let dy = e.deltaY * k;
  if (e.shiftKey && dx === 0) {
    dx = dy;
    dy = 0;
  }
  return { dx, dy };
}
