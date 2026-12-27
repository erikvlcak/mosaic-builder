import { useCallback, useEffect, useRef } from "react";
import type { Dispatch, RefObject } from "react";
import type { FigureAction } from "../model/figure-actions";
import { setPanelTransform } from "../model/figure-actions";
import type { PanelTransform } from "../model/panels";
import {
  clampZoom,
  panForCursorZoom,
  rectContains,
  snapTransform,
  type PanelRect,
} from "../render/coords";
import { guardClicks } from "./click-guard";
import {
  isDrag,
  isInContextMenu,
  isMenuPress,
  isOnScrollBar,
} from "./hit-test";
import { isTypingTarget, ownsKey } from "./key-owner";
import { resolvePointerDown } from "./resolve";

/** Zoom multiplier for the +/− key steps in Frame mode. */
const FRAME_ZOOM_STEP = 1.25;
/** Wheel/key bursts seal into ONE undo step after this settle delay. */
const COMMIT_SETTLE_MS = 250;

export interface FrameTarget {
  panelId: string;
  /** Panel rect in figure-px. */
  panelRect: PanelRect;
  transform: PanelTransform;
  imageW: number;
  imageH: number;
}

export interface FrameGestures {
  /** Wire into useViewportGestures' onFrameWheelPan. Deltas are CSS px. */
  wheelPan: (dx: number, dy: number) => void;
  /** Wire into useViewportGestures' onFrameWheelZoom. */
  wheelZoom: (e: { deltaY: number; clientX: number; clientY: number }) => void;
}

/**
 * Frame-mode gesture owner: while a panel is being framed, drag / wheel /
 * keys retarget from the viewport onto the framed image — POSITION-
 * INDEPENDENTLY within the canvas pane. Scroll over the framed panel, the
 * gutter, or a neighboring panel all pan the image the same way.
 *
 * Pointerdown is intercepted in the CAPTURE phase so object-local
 * handlers (annotation drags, track handles) can't compete while framing;
 * Space/middle still fall through to the viewport pan owner per the
 * resolver. Only the click after a drag is suppressed, so a click on another
 * picture exits frame mode AND still selects it, and double-click switches the
 * frame target through the existing handlers. `onClickBeside` does the same for
 * what selects on `pointerdown`.
 */
export function useFrameGestures(args: {
  scrollRef: RefObject<HTMLElement>;
  /** The canvas wrapper (the cssW × cssH box) — panel rects are relative to it. */
  wrapperRef: RefObject<HTMLElement>;
  /** null when not framing. */
  target: FrameTarget | null;
  /**
   * The transform as the last action left it. `target` is what was drawn last,
   * and on a slow computer several events come between two renders.
   */
  transformNow: (panelId: string) => PanelTransform | undefined;
  spaceHeld: boolean;
  /** An armed placement tool outranks Frame mode: a press is for the tool, and
   *  Esc is left for the global handler to disarm it. */
  toolArmed: boolean;
  figurePxW: number;
  figurePxH: number;
  cssW: number;
  cssH: number;
  dispatch: Dispatch<FigureAction>;
  onCommit: () => void;
  /** Exit frame mode (the panel stays selected). */
  onExit: () => void;
  /**
   * The click that ended framing, in figure px. Its press never reached the
   * objects, which select on `pointerdown`.
   */
  onClickBeside: (fx: number, fy: number, isShift: boolean) => void;
  /** False while the document is a background tab (design D15): no
   *  listeners, and a pending burst is sealed as if framing ended. */
  enabled?: boolean;
}): FrameGestures {
  const s = useRef(args);
  s.current = args;
  const active = args.target !== null && args.enabled !== false;

  const commitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleCommit = useCallback((): void => {
    if (commitTimerRef.current !== null) clearTimeout(commitTimerRef.current);
    commitTimerRef.current = setTimeout(() => {
      commitTimerRef.current = null;
      s.current.onCommit();
    }, COMMIT_SETTLE_MS);
  }, []);
  // Seal any pending wheel/key burst when framing ends or on unmount, so
  // the last transient dispatches aren't lost from history.
  useEffect(() => {
    return () => {
      if (commitTimerRef.current !== null) {
        clearTimeout(commitTimerRef.current);
        commitTimerRef.current = null;
        s.current.onCommit();
      }
    };
  }, [active]);

  const targetNow = useCallback((): FrameTarget | null => {
    const { target, transformNow } = s.current;
    if (target === null) return null;
    const transform = transformNow(target.panelId);
    return transform === undefined ? null : { ...target, transform };
  }, []);

  const applyTransform = useCallback((next: PanelTransform): void => {
    const cur = s.current;
    if (cur.target === null) return;
    cur.dispatch(setPanelTransform(cur.target.panelId, next));
  }, []);

  const snappedPan = useCallback(
    (panX: number, panY: number): PanelTransform | null => {
      const t = targetNow();
      if (t === null) return null;
      return snapTransform(
        { ...t.transform, panX, panY },
        t.panelRect.w,
        t.panelRect.h,
        t.imageW,
        t.imageH,
      );
    },
    [targetNow],
  );

  /** Cursor position in panel-local figure-px (origin at panel center), or
   *  the center itself when the cursor is outside the panel/wrapper. */
  const cursorPanelLocal = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } => {
      const cur = s.current;
      const t = cur.target;
      const wrapper = cur.wrapperRef.current;
      if (t === null || wrapper === null) return { x: 0, y: 0 };
      const rect = wrapper.getBoundingClientRect();
      const fx = (clientX - rect.left) * (cur.figurePxW / cur.cssW);
      const fy = (clientY - rect.top) * (cur.figurePxH / cur.cssH);
      if (!rectContains(t.panelRect, fx, fy)) return { x: 0, y: 0 }; // panel-center anchor
      return {
        x: fx - t.panelRect.x - t.panelRect.w / 2,
        y: fy - t.panelRect.y - t.panelRect.h / 2,
      };
    },
    [],
  );

  const zoomBy = useCallback(
    (factor: number, anchor: { x: number; y: number }): void => {
      const t = targetNow();
      if (t === null) return;
      const targetZoom = clampZoom(t.transform.zoom * factor, t.transform.fit);
      if (targetZoom === t.transform.zoom) return;
      const { panX, panY } = panForCursorZoom(
        t.transform,
        anchor.x,
        anchor.y,
        targetZoom,
      );
      const next = snapTransform(
        { ...t.transform, zoom: targetZoom, panX, panY },
        t.panelRect.w,
        t.panelRect.h,
        t.imageW,
        t.imageH,
      );
      applyTransform(next);
      scheduleCommit();
    },
    [targetNow, applyTransform, scheduleCommit],
  );

  // --- Wheel verbs (invoked by useViewportGestures via the resolver) ------

  const wheelPan = useCallback(
    (dx: number, dy: number): void => {
      const cur = s.current;
      const t = targetNow();
      if (t === null) return;
      // Scroll like content: wheel down moves the image up (mirrors how the
      // same gesture scrolls the viewport in Base mode).
      const next = snappedPan(
        t.transform.panX - dx * (cur.figurePxW / cur.cssW),
        t.transform.panY - dy * (cur.figurePxH / cur.cssH),
      );
      if (next === null) return;
      applyTransform(next);
      scheduleCommit();
    },
    [targetNow, snappedPan, applyTransform, scheduleCommit],
  );

  const wheelZoom = useCallback(
    (e: { deltaY: number; clientX: number; clientY: number }): void => {
      zoomBy(
        Math.exp(-e.deltaY * 0.0015),
        cursorPanelLocal(e.clientX, e.clientY),
      );
    },
    [zoomBy, cursorPanelLocal],
  );

  // --- Drag: pan the image from anywhere in the pane ----------------------

  useEffect(() => {
    const el = args.scrollRef.current;
    if (el === null || !active) return;

    const clicks = guardClicks(el);
    let drag: {
      x: number;
      y: number;
      startPanX: number;
      startPanY: number;
      moved: boolean;
    } | null = null;

    function onDown(e: PointerEvent): void {
      const cur = s.current;
      const t = targetNow();
      if (t === null) return;
      // Text can be typed on the image while framing.
      if (isTypingTarget(e.target)) return;
      if (isOnScrollBar(el!, e)) return;
      const intent = resolvePointerDown({
        frameMode: true,
        spaceHeld: cur.spaceHeld,
        button: e.button,
        menuPress: isMenuPress(e),
        toolArmed: cur.toolArmed,
        hit: "background", // hit-testing is irrelevant while framing
      });
      if (intent !== "frame-drag") return; // Space/middle → viewport pan owner; a menu press → none
      // Frame mode owns this drag: stop object-local handlers (annotation
      // moves, track handles) from also engaging. The click after a press that
      // stays in place still comes, so click-outside-exits and dblclick-switch
      // forward through the existing handlers.
      e.stopPropagation();
      drag = {
        x: e.clientX,
        y: e.clientY,
        startPanX: t.transform.panX,
        startPanY: t.transform.panY,
        moved: false,
      };
    }
    function onMove(e: PointerEvent): void {
      if (drag === null) return;
      const cur = s.current;
      const dxCss = e.clientX - drag.x;
      const dyCss = e.clientY - drag.y;
      if (!drag.moved && !isDrag(dxCss, dyCss)) return;
      drag.moved = true;
      clicks.spendPress();
      const next = snappedPan(
        drag.startPanX + dxCss * (cur.figurePxW / cur.cssW),
        drag.startPanY + dyCss * (cur.figurePxH / cur.cssH),
      );
      if (next !== null) applyTransform(next);
    }
    function onUp(e: PointerEvent): void {
      if (drag === null) return;
      const { clientX, clientY } = e;
      const wasDrag = drag.moved;
      const isAway = isDrag(clientX - drag.x, clientY - drag.y);
      drag = null;
      if (wasDrag) {
        s.current.onCommit();
        return;
      }
      // The pane had no moves: a scroll bar was dragged that lies over it.
      if (isAway) return;
      // A click: inside the framed panel it's a no-op (stay framing);
      // outside it exits, and selects what was clicked.
      const cur = s.current;
      const t = cur.target;
      const wrapper = cur.wrapperRef.current;
      if (t === null || wrapper === null) return;
      const rect = wrapper.getBoundingClientRect();
      const fx = (clientX - rect.left) * (cur.figurePxW / cur.cssW);
      const fy = (clientY - rect.top) * (cur.figurePxH / cur.cssH);
      if (rectContains(t.panelRect, fx, fy)) return;
      cur.onExit();
      cur.onClickBeside(fx, fy, e.shiftKey);
    }
    function onCancel(): void {
      if (drag?.moved === true) s.current.onCommit();
      drag = null;
    }

    el.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("blur", onCancel);
    return () => {
      clicks.remove();
      el.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("blur", onCancel);
    };
  }, [args.scrollRef, active, targetNow, snappedPan, applyTransform]);

  // --- Keys: zoom steps, nudge, exit --------------------------------------

  useEffect(() => {
    if (!active) return;

    function onKeyDown(e: KeyboardEvent): void {
      if (ownsKey(e)) return;
      // This runs before the open menu can stop its own keys.
      if (isInContextMenu(e.target)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return; // ⌘-chords stay global
      const cur = s.current;
      const t = targetNow();
      if (t === null) return;
      switch (e.key) {
        case "Escape":
          // Esc unwinds ONE level: an armed tool outranks frame mode, so
          // yield to the global handler (which disarms) in that case.
          if (cur.toolArmed) return;
          e.preventDefault();
          e.stopPropagation();
          cur.onExit();
          return;
        case "Enter":
          e.preventDefault();
          e.stopPropagation();
          cur.onExit();
          return;
        case "+":
        case "=":
          e.preventDefault();
          e.stopPropagation();
          zoomBy(FRAME_ZOOM_STEP, { x: 0, y: 0 });
          return;
        case "-":
          e.preventDefault();
          e.stopPropagation();
          zoomBy(1 / FRAME_ZOOM_STEP, { x: 0, y: 0 });
          return;
        case "ArrowLeft":
        case "ArrowRight":
        case "ArrowUp":
        case "ArrowDown": {
          e.preventDefault();
          e.stopPropagation();
          const step = e.shiftKey ? 10 : 1;
          const dx =
            e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
          const dy =
            e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
          const next = snappedPan(t.transform.panX + dx, t.transform.panY + dy);
          if (next !== null) {
            applyTransform(next);
            scheduleCommit();
          }
          return;
        }
      }
    }

    // Capture phase so consumed keys never reach useKeyboardShortcuts'
    // bubble-phase listener (Esc would otherwise ALSO clear selections). On
    // `document`, below `useEscape`: what lies over the figure closes first.
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [active, targetNow, zoomBy, snappedPan, applyTransform, scheduleCommit]);

  return { wheelPan, wheelZoom };
}
