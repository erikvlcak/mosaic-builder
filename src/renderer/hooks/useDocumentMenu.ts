import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from "react";
import type { Box } from "../components/ContextMenu/place-menu";
import { isMenuKey, isTextEntry } from "../components/ContextMenu/menu-keys";
import {
  annotationHit,
  menuHitsAt,
  panelAt,
  panelMenuKind,
  type HitFigure,
} from "../interaction/figure-hit";
import { isMenuPress } from "../interaction/hit-test";
import type { MenuHits, MenuTarget } from "../interaction/intents";
import {
  hitsOfSelection,
  labelTarget,
  selectedLabelIds,
  selectionFor,
  targetExists,
  targetRect,
  type CanvasSelection,
} from "../interaction/menu-target";
import { resolveContextMenu } from "../interaction/resolve";
import type { FigureState } from "../model/figure-state";
import { clamp } from "../render/coords";

export interface OpenMenu {
  target: MenuTarget;
  /** Where it opens, in window coordinates. */
  x: number;
  y: number;
  /**
   * The same point in figure px. The object's middle from the keyboard, and in
   * Frame mode when the click was beside the image's panel.
   */
  fx: number;
  fy: number;
  /**
   * What it edits, a label or the box around several, in window coordinates.
   * Where it was when the menu opened: a menu that followed a growing label
   * would move away from the pointer on its "+".
   */
  beside?: Box;
  /** Whether the user goes on in its first field, and not with the menu. */
  focusFirst?: boolean;
}

interface Args {
  /** The canvas pane, and the canvas box in it. */
  scrollRef: RefObject<HTMLElement>;
  wrapperRef: RefObject<HTMLElement>;
  figurePxPerCssPx: number;
  state: FigureState;
  hit: HitFigure;
  /** null when not framing. */
  framedPanelId: string | null;
  selection: CanvasSelection;
  /** Selects the object. Never called in Frame mode. */
  onSelect: (selection: CanvasSelection) => void;
  /** Saves pending edits and puts away what must not stay open. */
  onBeforeOpen: () => void;
  /** False in a background tab and below a dialog. */
  keysEnabled: boolean;
}

/**
 * Opens the menu of what was right-clicked on the canvas, or of what is
 * selected on Shift+F10 (right-click menu, design D2, D5, D9).
 */
export function useDocumentMenu(args: Args): {
  menu: OpenMenu | null;
  /** Opens a menu for an object that isn't on the canvas. */
  openAt: (target: MenuTarget, x: number, y: number) => void;
  /**
   * For a double-click or Enter on an annotation or a letter (one place for
   * settings, design D3). It is about that one, also in a multiple selection.
   */
  openLabel: (id: string) => void;
  close: () => void;
  onContextMenu: (e: MouseEvent) => void;
} {
  const s = useRef(args);
  s.current = args;
  const [menu, setMenu] = useState<OpenMenu | null>(null);

  // The native Undo works while a menu is open. During the render, so that no
  // menu is ever drawn for an object that is gone.
  if (menu !== null && !targetExists(menu.target, args.state)) setMenu(null);

  const close = useCallback(() => setMenu(null), []);

  const open = useCallback((next: OpenMenu): void => {
    s.current.onBeforeOpen();
    setMenu(next);
  }, []);

  const openAt = useCallback(
    (target: MenuTarget, x: number, y: number): void =>
      open({ target, x, y, ...figurePoint(s.current, x, y) }),
    [open],
  );

  const resolveAndSelect = useCallback((hits: MenuHits): MenuTarget => {
    const { state, framedPanelId, selection, onSelect } = s.current;
    const target = resolveContextMenu({
      framedPanelId,
      selectedAnnotationIds: selectedLabelIds(state, selection),
      hits,
    });
    if (framedPanelId === null) {
      onSelect(selectionFor(target, state, selection));
    }
    return target;
  }, []);

  const onContextMenu = useCallback(
    (e: MouseEvent): void => {
      // The system's Cut, Copy and Paste menu opens there (D21).
      if (isTextEntry(e.target)) return;
      e.preventDefault();
      const { state, hit, framedPanelId, figurePxPerCssPx } = s.current;
      const { fx, fy } = figurePoint(s.current, e.clientX, e.clientY);
      const target = resolveAndSelect({
        ...menuHitsAt(state, hit, fx, fy, figurePxPerCssPx),
        ...handleHit(e.target, state),
      });
      const isBeside =
        framedPanelId !== null &&
        panelAt(hit.panelRectsById, fx, fy) !== framedPanelId;
      const middle = isBeside ? targetMiddle(target, s.current) : null;
      open({
        target,
        x: e.clientX,
        y: e.clientY,
        fx,
        fy,
        ...middle,
        ...besideBox(target, s.current),
      });
    },
    [open, resolveAndSelect],
  );

  const openLabel = useCallback(
    (id: string): void => {
      const { state, framedPanelId, selection, onSelect } = s.current;
      const target = labelTarget(id, state);
      // Frame mode is about the framed image alone.
      if (target === null || framedPanelId !== null) return;
      onSelect(selectionFor(target, state, selection));
      open({
        target,
        ...keyboardAnchor(s.current, target),
        ...besideBox(target, s.current),
        focusFirst: true,
      });
    },
    [open],
  );

  const { keysEnabled } = args;
  useEffect(() => {
    if (!keysEnabled) return;
    function onKeyDown(e: KeyboardEvent): void {
      if (!isMenuKey(e) || isTextEntry(e.target)) return;
      // On Windows and Linux the same keys also fire `contextmenu`.
      e.preventDefault();
      const { state, selection } = s.current;
      const target = resolveAndSelect(hitsOfSelection(state, selection));
      open({
        target,
        ...keyboardAnchor(s.current, target),
        ...besideBox(target, s.current),
      });
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [keysEnabled, open, resolveAndSelect]);

  return { menu, openAt, openLabel, close, onContextMenu };
}

/**
 * For the canvas pane's `onPointerDownCapture`: the press that opens a menu
 * starts nothing below it, no drag, no tool, no restored panel (D7, D8).
 */
export function stopMenuPress(e: PointerEvent): void {
  if (isMenuPress(e)) e.stopPropagation();
}

/** Handles and the × stick out of their object, and lie on top of the rest. */
function handleHit(
  el: EventTarget,
  state: FigureState,
): Partial<MenuHits> | null {
  if (!(el instanceof HTMLElement)) return null;
  const { handleOf: id, handleOfPanel } = el.dataset;
  const panel = state.panels.find((p) => p.id === handleOfPanel);
  if (panel !== undefined) {
    return {
      annotation: null,
      letterPanelId: null,
      gutterStrip: false,
      panel: { id: panel.id, kind: panelMenuKind(panel) },
    };
  }
  const annotation = annotationHit(state.annotations.find((a) => a.id === id));
  // Null rather than a null `annotation`, which would replace the one found by
  // its position.
  return annotation === null ? null : { annotation };
}

/** The figure's px at a point of the window. */
export function figurePoint(
  {
    wrapperRef,
    figurePxPerCssPx,
  }: Pick<Args, "wrapperRef" | "figurePxPerCssPx">,
  x: number,
  y: number,
): { fx: number; fy: number } {
  const box = wrapperRef.current?.getBoundingClientRect();
  return {
    fx: (x - (box?.left ?? 0)) * figurePxPerCssPx,
    fy: (y - (box?.top ?? 0)) * figurePxPerCssPx,
  };
}

/** In figure px, or null when the object has no place. */
function targetMiddle(
  target: MenuTarget,
  { state, hit }: Args,
): { fx: number; fy: number } | null {
  const rect = targetRect(target, state, hit);
  if (rect === null) return null;
  return { fx: rect.x + rect.w / 2, fy: rect.y + rect.h / 2 };
}

/**
 * The menu of a small object, or of several, would hide just what it changes.
 * Where several leave no room near the click, it opens there after all. A panel
 * is large, and its menu opens there like any other.
 */
function opensBeside(target: MenuTarget): boolean {
  switch (target.kind) {
    case "text":
    case "symbol":
    case "scalebar":
    case "letter":
    case "annotations":
      return true;
    case "image":
    case "empty-panel":
    case "hidden-panel":
    case "gap":
    case "gutter":
    case "pane":
    case "file":
    case "folder":
    case "other-image":
      return false;
  }
}

function besideBox(target: MenuTarget, args: Args): { beside?: Box } {
  if (!opensBeside(target)) return {};
  const { wrapperRef, figurePxPerCssPx, state, hit } = args;
  const rect = targetRect(target, state, hit);
  const box = wrapperRef.current?.getBoundingClientRect();
  if (rect === null || box === undefined) return {};
  const left = box.left + rect.x / figurePxPerCssPx;
  const top = box.top + rect.y / figurePxPerCssPx;
  return {
    beside: {
      left,
      top,
      right: left + rect.w / figurePxPerCssPx,
      bottom: top + rect.h / figurePxPerCssPx,
    },
  };
}

/** The object's middle, or the nearest visible point of the pane. */
function keyboardAnchor(
  args: Args,
  target: MenuTarget,
): Omit<OpenMenu, "target"> {
  const { scrollRef, wrapperRef, figurePxPerCssPx } = args;
  const pane = scrollRef.current;
  const box = wrapperRef.current?.getBoundingClientRect();
  if (pane === null || box === undefined) return { x: 0, y: 0, fx: 0, fy: 0 };
  const { left, top } = pane.getBoundingClientRect();
  // Without the scroll bars.
  const { clientWidth: width, clientHeight: height } = pane;
  const middle = targetMiddle(target, args);
  if (middle === null) {
    const x = left + width / 2;
    const y = top + height / 2;
    return { x, y, ...figurePoint(args, x, y) };
  }
  return {
    x: clamp(box.left + middle.fx / figurePxPerCssPx, left, left + width),
    y: clamp(box.top + middle.fy / figurePxPerCssPx, top, top + height),
    ...middle,
  };
}
