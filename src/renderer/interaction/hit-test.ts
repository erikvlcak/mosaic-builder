import { IS_MAC } from "../platform/shortcuts";
import type { PointerHit } from "./intents";

/**
 * Classify a pointer-event target for `resolvePointerDown`. Interactive
 * elements (annotations, handles, chips, popovers, occupied panels) carry a
 * `data-interactive` attribute; occupied panels use the value "panel" so
 * the resolver can route them to native HTML5 drag. No attribute anywhere
 * up the tree means the press landed on pannable background.
 *
 * DOM-flavored on purpose (kept out of resolve.ts so that file stays pure
 * and node-testable).
 */
export function hitFromTarget(target: EventTarget | null): PointerHit {
  if (!(target instanceof Element)) return "background";
  const el = target.closest("[data-interactive]");
  if (el === null) return "background";
  return el.getAttribute("data-interactive") === "panel"
    ? "placed-panel"
    : "interactive";
}

/** A press that moves less than this many CSS px is a click, not a drag. */
const DRAG_MIN_PX = 4;

export function isDrag(dxCss: number, dyCss: number): boolean {
  return Math.hypot(dxCss, dyCss) >= DRAG_MIN_PX;
}

/**
 * A press whose `contextmenu` opens a menu (right-click menu, design D8). On a
 * Mac, Ctrl+click arrives as button 0.
 */
export function isMenuPress(
  e: { button: number; ctrlKey: boolean },
  isMac: boolean = IS_MAC,
): boolean {
  return e.button === 2 || (isMac && e.button === 0 && e.ctrlKey);
}

export function isInContextMenu(target: EventTarget | null): boolean {
  return (
    target instanceof Element && target.closest("[data-context-menu]") !== null
  );
}

/** A button, a link or a row of the left panel: Enter is theirs. */
export function isPressedByEnter(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.tagName === "BUTTON" ||
      target.tagName === "A" ||
      target.tabIndex >= 0)
  );
}
