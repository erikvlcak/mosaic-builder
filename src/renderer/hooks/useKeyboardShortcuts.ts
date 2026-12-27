import { useEffect, useRef } from "react";
import { ownsKey } from "../interaction/key-owner";

const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
/** In figure px, as for a picture in Frame mode. */
const LONG_NUDGE_PX = 10;

export interface ShortcutHandlers {
  onMerge: () => void;
  onUnmerge: () => void;
  onEscape: () => void;
  onRotate90?: () => void;
  onFlipH?: () => void;
  onFlipV?: () => void;
  onResetTransform?: () => void;
  /**
   * Delete / Backspace removes the currently-selected annotation. Returns
   * true when the keystroke was consumed (annotations keep priority over
   * panel unplacing).
   */
  onDeleteAnnotation?: () => boolean;
  /** Delete / Backspace with a placed panel selected and NO annotation
   *  selected: take the image out of the panel. */
  onUnplacePanel?: () => void;
  /** Enter with a placed panel selected: enter Frame mode. */
  onEnterFrame?: () => void;
  /**
   * An arrow key, with Shift for a longer way: moves the selected labels. False
   * without any, and the key does what it does in a browser.
   */
  onNudge?: (dx: number, dy: number) => boolean;
  /** Cmd/Ctrl-Z. */
  onUndo?: () => void;
  /** Cmd/Ctrl-Shift-Z. */
  onRedo?: () => void;
}

/**
 * `enabled` is false while the document is a background tab (design D15) or
 * behind an open window, so only what the user sees answers.
 */
export function useKeyboardShortcuts(
  h: ShortcutHandlers,
  enabled = true,
): void {
  const hRef = useRef(h);
  hRef.current = h;
  useEffect(() => {
    if (!enabled) return;
    function onKey(e: KeyboardEvent): void {
      const handlers = hRef.current;
      // Cmd/Ctrl-Z and Cmd/Ctrl-Shift-Z come first — they intentionally
      // require a modifier and would otherwise be filtered out below.
      const isModZ =
        (e.metaKey || e.ctrlKey) &&
        !e.altKey &&
        (e.key === "z" || e.key === "Z");
      if (isModZ) {
        if (ownsKey(e)) return;
        e.preventDefault();
        if (e.shiftKey) {
          if (handlers.onRedo) handlers.onRedo();
        } else {
          if (handlers.onUndo) handlers.onUndo();
        }
        return;
      }
      // ⌘+/⌘−/⌘0/⌘1 are NOT handled here: viewport zoom is single-bound to
      // the View menu (accelerators consume the keystroke and arrive as
      // MENU_EVENTS). A second in-page binding would double-fire.
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (ownsKey(e)) return;
      if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        handlers.onMerge();
      } else if (e.key === "u" || e.key === "U") {
        e.preventDefault();
        handlers.onUnmerge();
      } else if (e.key === "r" || e.key === "R") {
        if (handlers.onRotate90) {
          e.preventDefault();
          handlers.onRotate90();
        }
      } else if (e.key === "h" || e.key === "H") {
        if (handlers.onFlipH) {
          e.preventDefault();
          handlers.onFlipH();
        }
      } else if (e.key === "v" || e.key === "V") {
        if (handlers.onFlipV) {
          e.preventDefault();
          handlers.onFlipV();
        }
      } else if (e.key === "0") {
        if (handlers.onResetTransform) {
          e.preventDefault();
          handlers.onResetTransform();
        }
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if (handlers.onDeleteAnnotation || handlers.onUnplacePanel) {
          e.preventDefault();
          const consumed = handlers.onDeleteAnnotation?.() === true;
          if (!consumed) handlers.onUnplacePanel?.();
        }
      } else if (e.key in ARROWS) {
        const [dx, dy] = ARROWS[e.key]!;
        const px = e.shiftKey ? LONG_NUDGE_PX : 1;
        if (handlers.onNudge?.(dx * px, dy * px) === true) e.preventDefault();
      } else if (e.key === "Enter") {
        if (handlers.onEnterFrame) handlers.onEnterFrame();
      } else if (e.key === "Escape") {
        handlers.onEscape();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}
