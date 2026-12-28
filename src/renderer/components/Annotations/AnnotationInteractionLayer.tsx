/**
 * Pointer/keyboard layer that owns annotation creation, selection, and
 * drag-to-move. Mounted as a sibling of GridCells, sized cssW × cssH over
 * the figure canvas.
 *
 * Pointer-events policy:
 *  - In `select` mode, the layer itself is `pointer-events: none`. Each
 *    annotation has a small invisible hit-rect with `pointer-events: auto`.
 *    A trailing transparent backdrop (also auto) catches "clicked nothing"
 *    and clears the current selection.
 *  - In any creation tool (`text`/`symbol`/`scalebar`), the layer is
 *    `pointer-events: auto` so it captures every click and the underlying
 *    GridCells layer cannot steal the gesture.
 *
 * Coordinate system: input coords come in as DOM-relative CSS px; we
 * convert to figure-px via `figurePxW / cssW`. In M6 these are equal so
 * the factor is 1.0, but the math is written generally.
 *
 * NOTE: Global gestures never route through this layer. The viewport pan
 * owner (interaction/useViewportGestures) skips any target stamped
 * `data-interactive` (every hit-rect and handle here carries it), Space =
 * the hand tool (every pointerdown below early-returns via useSpaceHeld),
 * and Frame mode intercepts pointerdowns in capture phase before they
 * reach these handlers. This layer only owns object-local gestures.
 */

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import type { Dispatch } from "react";
import type { Figure } from "../../model/types";
import { unitsFor, type LengthUnits } from "./length-units";
import { ScaleBarPopover } from "./ScaleBarPopover";
import type {
  BarLength,
  SymbolAnnotation,
  TextAnnotation,
} from "../../model/annotations";
import { groundFor } from "../../model/color";
import { scaleBarLook } from "../../model/own-style";
import { sameValue } from "../../model/same-value";
import { lineHeight } from "../../model/text-size";
import { isWindowSwitch } from "../../hooks/useFieldCommit";
import { useOpenField } from "../../hooks/useOpenFields";
import { changeTyping } from "../../hooks/change-typing";
import type { FigureAction } from "../../model/figure-actions";
import {
  addAnnotation,
  canMeasure,
  setOwnStyle,
  updateAnnotation,
  removeAnnotation,
} from "../../model/figure-actions";
import {
  browseZoneRect,
  rectContains,
  type PanelRect,
} from "../../render/coords";
import { snapDelta, type Guideline, type SnapRect } from "../../render/snap";
import { DRAG_MIME, parseDrag, type DragPayload } from "../../dnd/drag-payload";
import type { ImagePoolItem } from "../../model/pool";
import type { Tool } from "../Toolbar/AnnotationToolbar";
import {
  addToSelection,
  clearSelection,
  removeFromSelection,
  replaceSelection,
  singleSelectedId,
} from "../../state/anno-selection";
import {
  annotationRect,
  clickAreas,
  isUserAnno,
  letterRects,
  nearestCorner,
  panelAt,
  type GridHit,
  type HitFigure,
  type UserAnno,
} from "../../interaction/figure-hit";
import { HANDLE_PX, isDrag } from "../../interaction/hit-test";
import { useSpaceHeld } from "../../interaction/InteractionContext";
import {
  movePatch,
  newBarLength,
  newAnnoId,
  newScaleBar,
  newSymbol,
  newText,
  type NewBarLength,
} from "./new-annotation";

export interface AnnotationLayerHandle {
  /**
   * A click at a point in figure px whose press never got here. Pictures and
   * what else has a click handler of its own are left out.
   */
  clickAt: (fx: number, fy: number, isShift: boolean) => void;
  /** Opens the inline text field at a point in figure px, without a tool. */
  openTextAt: (fx: number, fy: number) => void;
}

interface Props {
  activeTool: Tool;
  /** The shape that the Symbol tool places. */
  symbolId: string;
  /**
   * The length and unit that the click-to-place popover offers. What is typed
   * there goes back through `onNextBarLengthChange`, for the next bar.
   */
  nextBarLength: NewBarLength;
  onNextBarLengthChange: (next: NewBarLength) => void;
  figure: Figure;
  /** Panel rects in FIGURE-PX, keyed by panel id. */
  panelRectsById: ReadonlyMap<string, PanelRect>;
  /** Pool items keyed by image id. Used to gate scalebar tool on calibration. */
  imagesById: Map<string, ImagePoolItem>;
  /** Wrapper CSS dimensions (used to scale figure-px → CSS-px). */
  cssW: number;
  cssH: number;
  /** Figure-canvas pixel dimensions. */
  figurePxW: number;
  figurePxH: number;
  /**
   * Current selection. A 1-element set behaves exactly like the legacy
   * single-id selection — chrome and drag unchanged.
   * A larger set engages multi-select: per-anno chrome on every member, a
   * group bounding box, and bulk drag.
   */
  selectedAnnotationIds: ReadonlySet<string>;
  /** Replace the entire selection set. */
  onSelectionChange: (next: ReadonlySet<string>) => void;
  /** When the text-input is open we need to suppress the global Delete shortcut. */
  onEditingChange?: (editing: boolean) => void;
  dispatch: Dispatch<FigureAction>;
  /** A move, resize or rotate drag ended: the whole drag is one undo step. */
  onCommit?: () => void;
  /**
   * Forward drops of a panel's image that land on this layer to the panel
   * underneath. The layer sits at zIndex 3 above the GridCells panels and
   * intercepts drag events; without this passthrough, dragging an image onto
   * an empty panel is silently ignored. Hit-testing uses `panelRectsById`.
   * Same payload shape as GridCells's `DropEvent`.
   */
  onImageDrop?: (e: { from: DragPayload; targetPanelId: string }) => void;
  /**
   * Forward dragover hover changes to the parent so the drop-ghost layer can
   * preview the would-be placement. The annotation layer is the topmost
   * hit-target so dragover on a panel underneath never reaches GridCells —
   * hit-test panelRectsById and report.
   */
  onImageDragHoverChange?: (panelId: string | null) => void;
  /**
   * Forward native dblclick to a panel hit-tested via panelRectsById.
   * Without this, GridCells's per-panel onDoubleClick never fires in
   * select mode because the layer's backdrop (pointerEvents: auto) is
   * the topmost hit-target and dblclick doesn't bubble between siblings.
   */
  onPanelDoubleClick?: (panelId: string) => void;
  /**
   * What the grid has at a point in figure px. The parent answers from its
   * `FigureState`, because `figure` has no hidden panels.
   */
  gridHitAt?: (fx: number, fy: number) => GridHit | null;
  /**
   * Forward a backdrop click (no drag) to the
   * panel `gridHitAt` finds. Mirrors `onPanelDoubleClick`.
   * The backdrop covers empty and hidden panels; without this forward, a
   * click there would never reach GridCells's per-panel onClick to select it.
   */
  onPanelClick?: (panelId: string) => void;
  /** The same click with Shift held, which marks a panel for merging. */
  onPanelShiftClick?: (panelId: string) => void;
  /**
   * The same click on a grid *hole* (a cell no panel covers, from
   * DELETE_PANEL), so the panel can be restored: GridCells's hole onClick
   * never fires on its own either.
   */
  onHoleClick?: (row: number, col: number) => void;
  /** The same click where nothing lies: on a gutter. */
  onBackgroundClick?: () => void;
  /**
   * Where the grid's dividers are dragged. The layer lets the press through
   * there, except on a label and while a tool is armed.
   */
  dividerRects?: readonly PanelRect[];
  /** A double-click on an annotation or a letter. */
  onOpenLabel?: (id: string) => void;
  /**
   * Placement tools are one-shot stamps: called after a placement commits
   * (unless Shift was held at the placing click) so the parent ends the tool.
   */
  onToolAutoReturn?: () => void;
  /**
   * Scale-bar guided flow: called when the scale tool clicks an image panel
   * whose image is not yet calibrated. The parent opens the calibration modal
   * for that image and, on success, places the requested bar. When provided,
   * this replaces the old dead-end error banner for the uncalibrated case.
   * `keepArmed` is for the time after the bar, as for one placed at once.
   */
  onRequestCalibration?: (
    imageId: string,
    panelId: string,
    keepArmed: boolean,
  ) => void;
}

interface DragState {
  pointerId: number;
  /**
   * - "move": translate whole annotation (body hit-rect drag). When the
   *   selection set has > 1 member and the dragged anno is in it, every
   *   selected anno translates by the same delta — see `bulkSnapshots`.
   * - "symbol-corner": drag one corner of a selected symbol (center-anchored
   *   resize — see onSymbolCornerPointerMove).
   * - "symbol-rotate": drag the rotation grip above a selected symbol.
   * - "backdrop-press": a press on empty space in select mode. Tracks
   *   click-vs-drag: a click clears/forwards selection, a drag is a view pan
   *   (owned by useCanvasZoom) and this gesture does nothing on release.
   */
  kind: "move" | "symbol-corner" | "symbol-rotate" | "backdrop-press";
  /** Origin in figure-px. */
  startFx: number;
  startFy: number;
  /** Current pointer in figure-px (updated as we move). */
  curFx: number;
  curFy: number;
  /**
   * For "backdrop-press" only: where it began on the screen. The figure goes
   * with the pointer when the view is dragged, so in figure px it never moves.
   */
  startClient?: { x: number; y: number };
  /** For "move" only: a click takes this one out of the selection. */
  deselectOnClick?: string;
  /** Annotation being moved/resized (for "move", "symbol-*"). */
  movingId?: string;
  /** Original annotation snapshot (for "move", "symbol-*"). */
  startAnno?: UserAnno;
  /**
   * Per-anno snapshots for a bulk "move" drag. Keyed by annotation id and
   * populated only when the user grabs a member of a > 1 selection. Each
   * pointermove patches every entry by the same dx/dy.
   */
  bulkSnapshots?: Map<string, UserAnno>;
  /** Which corner is being dragged ("symbol-corner" only). */
  corner?: "tl" | "tr" | "bl" | "br";
  /** For "symbol-rotate" only: the angle (degrees) the symbol had at drag start. */
  startRotationDeg?: number;
  /**
   * For "symbol-rotate" only: the angle (radians) from the symbol center to
   * the initial pointer position. We subtract this baseline from atan2
   * readings while the rotation handle is dragged so the symbol doesn't snap
   * on grab.
   */
  startGripAngleRad?: number;
  /** Backdrop press only: shift held at press (preserves the selection on click). */
  shiftKey?: boolean;
  /**
   * For "move" only: the bbox (figure-px) of the moving anno (or union
   * for a bulk drag) at drag-start. Used to compute the snap-source rect
   * each pointermove without querying the live (already-translated)
   * annotation state.
   */
  startBbox?: { x: number; y: number; w: number; h: number };
  /**
   * For "move" only: ids excluded from the snap-candidate list (the
   * moving anno, plus all bulk-selected siblings). Letters are kept as
   * candidates per spec — alignment targets but never moved.
   */
  excludeIds?: ReadonlySet<string>;
}

interface PendingScalebar {
  /** A new one for every click, so that its window starts anew. */
  id: string;
  panelId: string;
  /** CSS px relative to the layer (for popover positioning). */
  cssX: number;
  cssY: number;
  /** Shift was held at the arming click — keep the tool armed after Add. */
  keepArmed: boolean;
  /** What the popover started with. Only another length is the user's choice. */
  offered: BarLength | null;
  units: LengthUnits;
}

interface PendingText {
  /**
   * The label's id, from the moment the field opens. Its blur and a tool
   * change can both commit in one render, and the reducer drops the second
   * only when the id is the same.
   */
  id: string;
  /** Figure-px coordinates of the new text annotation. */
  fx: number;
  fy: number;
  /**
   * Leave the tool as it is after commit: Shift was held at the placing
   * click, or no tool placed it.
   */
  keepArmed: boolean;
}

// Minimum symbol side length (figure-px) when resizing via corner handles.
// Symbols are center-anchored — half-extents any smaller render visually
// as a single pixel.
const MIN_SYMBOL_DIM = 8;

// How far from a symbol's middle its handles are at least, in CSS px, so that a
// small symbol has room between them to be dragged by.
const MIN_HANDLE_OFFSET_PX = 12;

// From the upper handles to the one that turns the symbol, in CSS px.
const ROTATE_HANDLE_GAP_PX = 16;

const DELETE_BUTTON_PX = 24;

// From a label's corner to the delete button, in CSS px: sideways clear of the
// corner handle, and up to the height of the one that turns the symbol.
const DELETE_BUTTON_SIDE_GAP_PX = HANDLE_PX / 2 + 2;
const DELETE_BUTTON_TOP_GAP_PX = ROTATE_HANDLE_GAP_PX - DELETE_BUTTON_PX / 2;

// The padding of the canvas pane. Further out, a button would be cut off.
const VISIBLE_MARGIN_PX = 24;

// How long the scalebar error banner stays visible (ms).
const SCALEBAR_ERROR_TTL_MS = 2500;

/**
 * Decompose `cssW × cssH` minus a set of axis-aligned holes into a list
 * of horizontal strips that tile the complement. Used for the select-mode
 * backdrop: holes are occupied-panel rects (so HTML5 dragstart on a
 * `<div draggable>` panel reaches GridCells underneath) plus the editing
 * panel rect (so PanelInteractionLayer's pan/resize handles aren't
 * eclipsed). Strips outside any hole keep `pointerEvents: auto` so
 * click-to-clear and click-forwarding continue to work on gutters and
 * empty panels.
 *
 * Algorithm: horizontal-band sweep. The y-axis is split at every hole's
 * top/bottom edge; each band emits the x-complement of the holes that
 * overlap it. A single hole produces 4 strips (top/bottom/left/right) —
 * matches the legacy editing-rect "donut" exactly. No holes → one
 * full-coverage strip.
 */
interface BackdropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}
function carveBackdropStrips(
  cssW: number,
  cssH: number,
  holes: ReadonlyArray<BackdropRect>,
): BackdropRect[] {
  if (holes.length === 0) {
    return [{ x: 0, y: 0, w: cssW, h: cssH }];
  }
  const ys = new Set<number>([0, cssH]);
  for (const h of holes) {
    ys.add(Math.max(0, Math.min(cssH, h.y)));
    ys.add(Math.max(0, Math.min(cssH, h.y + h.h)));
  }
  const sortedYs = Array.from(ys).sort((a, b) => a - b);
  const out: BackdropRect[] = [];
  for (let i = 0; i < sortedYs.length - 1; i++) {
    const yTop = sortedYs[i] as number;
    const yBot = sortedYs[i + 1] as number;
    if (yBot <= yTop) continue;
    // Holes that fully span this band on the y-axis carve x-intervals.
    const bandHoles = holes
      .filter((h) => h.y <= yTop && h.y + h.h >= yBot)
      .map((h) => ({
        x0: Math.max(0, Math.min(cssW, h.x)),
        x1: Math.max(0, Math.min(cssW, h.x + h.w)),
      }))
      .filter((iv) => iv.x1 > iv.x0)
      .sort((a, b) => a.x0 - b.x0);
    // Walk left → right, emitting strips between hole intervals.
    let cursor = 0;
    for (const iv of bandHoles) {
      if (iv.x0 > cursor) {
        out.push({ x: cursor, y: yTop, w: iv.x0 - cursor, h: yBot - yTop });
      }
      cursor = Math.max(cursor, iv.x1);
    }
    if (cursor < cssW) {
      out.push({ x: cursor, y: yTop, w: cssW - cursor, h: yBot - yTop });
    }
  }
  return out;
}

export const AnnotationInteractionLayer = forwardRef<
  AnnotationLayerHandle,
  Props
>(function AnnotationInteractionLayer(
  {
    activeTool: chosenTool,
    symbolId,
    nextBarLength,
    onNextBarLengthChange,
    figure,
    panelRectsById,
    imagesById,
    cssW,
    cssH,
    figurePxW,
    figurePxH,
    selectedAnnotationIds,
    onSelectionChange,
    onEditingChange,
    dispatch,
    onCommit,
    onImageDrop,
    onImageDragHoverChange,
    onPanelDoubleClick,
    gridHitAt,
    onPanelClick,
    onPanelShiftClick,
    onHoleClick,
    onBackgroundClick,
    dividerRects,
    onOpenLabel,
    onToolAutoReturn,
    onRequestCalibration,
  },
  handle,
): JSX.Element {
  const [pendingText, setPendingText] = useState<PendingText | null>(null);
  // A label that ends the tool is typed as in Select: the press that finishes
  // it then goes to what lies under the pointer, not to the tool.
  const activeTool =
    pendingText !== null && !pendingText.keepArmed ? "select" : chosenTool;
  // Single-select id (null when 0 or > 1 selected). Reused throughout
  // chrome/handles/effects so existing single-select code paths are
  // untouched when the user has exactly one annotation selected.
  const selectedAnnotationId = singleSelectedId(selectedAnnotationIds);
  // Space = hand tool: every pointerdown below yields (returns before
  // stopPropagation/capture) so the press bubbles to the viewport pan owner.
  const spaceHeld = useSpaceHeld();
  const ref = useRef<HTMLDivElement | null>(null);
  const textInputRef = useRef<HTMLTextAreaElement | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  // The press has become a drag, however near the pointer comes back. A ref,
  // because a quick release comes before the last move is rendered.
  const hasMoved = useRef(false);
  const pressedAt = useRef<{ x: number; y: number } | null>(null);
  /**
   * Active alignment guidelines (spec 14). Set during a "move" drag and
   * cleared on pointerup. Re-rendered as faint SVG lines inside the
   * layer overlay below.
   */
  const [guidelines, setGuidelines] = useState<readonly Guideline[]>([]);
  /**
   * Last bucketed (integer figure-px) translation we recomputed snap
   * for. Pointermove can fire ~120Hz with sub-pixel deltas, so we
   * short-circuit when the rounded delta hasn't changed — same idea as
   * dirty-checking on int coordinates.
   */
  const lastSnapBucketRef = useRef<{ dx: number; dy: number } | null>(null);
  const [pendingScalebar, setPendingScalebar] =
    useState<PendingScalebar | null>(null);
  // Controlled value for the inline text input. Mirroring it in React state
  // (instead of relying on the DOM input's defaultValue) makes the commit
  // path immune to focus loss / blur racing the keydown.
  const [pendingTextValue, setPendingTextValue] = useState<string>("");
  /**
   * Transient error banner shown when the scalebar tool clicks an
   * uncalibrated/empty panel. Auto-dismissed after SCALEBAR_ERROR_TTL_MS.
   * Coordinates are CSS-px relative to the layer.
   */
  const [scalebarError, setScalebarError] = useState<{
    message: string;
    cssX: number;
    cssY: number;
  } | null>(null);
  const scalebarErrorTimerRef = useRef<number | null>(null);

  /**
   * Show the transient scalebar error banner. Replaces any existing timer
   * so rapid repeated clicks reset the fade-out.
   */
  function flashScalebarError(
    message: string,
    cssX: number,
    cssY: number,
  ): void {
    if (scalebarErrorTimerRef.current !== null) {
      window.clearTimeout(scalebarErrorTimerRef.current);
    }
    setScalebarError({ message, cssX, cssY });
    scalebarErrorTimerRef.current = window.setTimeout(() => {
      setScalebarError(null);
      scalebarErrorTimerRef.current = null;
    }, SCALEBAR_ERROR_TTL_MS);
  }

  // Clean up the error timer on unmount.
  useEffect(() => {
    return () => {
      if (scalebarErrorTimerRef.current !== null) {
        window.clearTimeout(scalebarErrorTimerRef.current);
      }
    };
  }, []);

  const hit: HitFigure = { figure, panelRectsById, imagesById };
  const cssToFigX = figurePxW / cssW;
  const cssToFigY = figurePxH / cssH;
  const figToCssX = cssW / figurePxW;
  const figToCssY = cssH / figurePxH;

  // Notify the parent when an inline editor is open so it can suspend
  // global Delete/Backspace shortcuts.
  useEffect(() => {
    onEditingChange?.(pendingText !== null);
  }, [pendingText, onEditingChange]);

  // Reset transient state on tool change. Commit any typed-but-uncommitted
  // caption first (mirroring the Enter/blur paths) so switching tools mid-type
  // doesn't silently lose the text. finishText no-ops on empty/null, so
  // this is safe when there's nothing pending. A half-configured scalebar
  // popover is deliberately discarded (not committed): committing a
  // half-entered length would create a wrong scale bar; closing it is correct.
  useEffect(() => {
    finishTextRef.current();
    setDrag(null);
    setPendingScalebar(null);
    setGuidelines([]);
    lastSnapBucketRef.current = null;
  }, [chosenTool]);

  // Imperatively focus the inline text input AFTER it mounts. `autoFocus`
  // races the synthetic pointerdown that opened it — when the layer is the
  // pointerdown target, the browser keeps focus on document.body so the
  // input never receives keystrokes. A useEffect runs post-commit, after
  // the pointerdown has fully resolved.
  useEffect(() => {
    if (pendingText === null) {
      setPendingTextValue("");
      return;
    }
    // requestAnimationFrame ensures we run after the input is in the DOM
    // and after any pending focus changes from the click that opened it.
    const handle = requestAnimationFrame(() => {
      textInputRef.current?.focus();
      textInputRef.current?.select();
    });
    return () => cancelAnimationFrame(handle);
  }, [pendingText]);

  function clientToFigure(
    e: React.PointerEvent | PointerEvent,
  ): { fx: number; fy: number; cssX: number; cssY: number } | null {
    const el = ref.current;
    if (el === null) return null;
    const r = el.getBoundingClientRect();
    const cssX = e.clientX - r.left;
    const cssY = e.clientY - r.top;
    return { fx: cssX * cssToFigX, fy: cssY * cssToFigY, cssX, cssY };
  }

  // -------------------------------------------------------------------
  // CREATION TOOLS — pointer handlers on the full layer.
  // -------------------------------------------------------------------

  function onLayerPointerDown(e: React.PointerEvent<HTMLDivElement>): void {
    if (spaceHeld) return;
    if (activeTool === "select") return; // handled per-hitrect
    if (e.button !== 0) return;
    const c = clientToFigure(e);
    if (c === null) return;

    if (activeTool === "text") {
      setPendingText({
        id: newAnnoId(),
        fx: c.fx,
        fy: c.fy,
        keepArmed: e.shiftKey,
      });
      return;
    }

    if (activeTool === "scalebar") {
      const panelId = panelAt(panelRectsById, c.fx, c.fy);
      if (panelId === null) return;
      const panel = figure.panels.find((p) => p.panelId === panelId);
      if (panel === undefined || panel.kind !== "image") {
        console.warn(
          `[scalebar] Cannot add scale bar: panel ${panel?.panelId ?? "(none)"} requires a calibrated image. ` +
            `Use the "Calibrate…" button on the panel toolbar first.`,
        );
        flashScalebarError("Place an image first.", c.cssX, c.cssY);
        return;
      }
      const img = imagesById.get(panel.imageId);
      if (img === undefined || !canMeasure(img, nextBarLength.lengthUnit)) {
        // Uncalibrated image: instead of dead-ending, open the calibration
        // flow for this image. The parent stashes the pending placement and
        // places the bar once calibration succeeds. Fall back to the error
        // banner only when no calibration entry point is wired.
        if (onRequestCalibration !== undefined && panel.panelId !== undefined) {
          onRequestCalibration(panel.imageId, panel.panelId, e.shiftKey);
          return;
        }
        flashScalebarError(
          "Calibrate this image first (Calibrate… button).",
          c.cssX,
          c.cssY,
        );
        return;
      }
      setPendingScalebar({
        id: newAnnoId(),
        panelId,
        cssX: c.cssX,
        cssY: c.cssY,
        keepArmed: e.shiftKey,
        offered: newBarLength(panelId, nextBarLength, hit),
        units: unitsFor(img),
      });
      return;
    }

    if (activeTool === "symbol") {
      // Click-to-place, no drag-to-size: the four corner handles + rotation
      // handle take over after selection.
      dispatch(addAnnotation(newSymbol(c.fx, c.fy, symbolId, hit)));
      // One-shot stamp: placing ends the tool (no auto-select of the new
      // symbol). Shift+click keeps it armed for
      // stamping several in a row.
      if (!e.shiftKey) onToolAutoReturn?.();
      return;
    }
  }

  function onLayerPointerUp(e: React.PointerEvent<HTMLDivElement>): void {
    if (drag === null || drag.pointerId !== e.pointerId) {
      return;
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDrag(null);
  }

  // -------------------------------------------------------------------
  // SELECT TOOL — backdrop press (click-vs-pan discrimination on empty
  // space).
  //
  // Mounted on the backdrop div (zIndex below the per-anno hit-rects), so
  // any pointerdown on a real annotation goes to onHitPointerDown instead.
  // -------------------------------------------------------------------

  function onBackdropPointerDown(e: React.PointerEvent<HTMLDivElement>): void {
    if (spaceHeld) return;
    if (e.button !== 0) return;
    if (activeTool !== "select") return;
    // Hit-rects are above this div in DOM order and stopPropagation, so an
    // event arriving here means the user pressed empty space. Belt-and-
    // braces: bail out unless the event target IS the backdrop itself.
    if (e.target !== e.currentTarget) return;
    const c = clientToFigure(e);
    if (c === null) return;
    // We do NOT setPointerCapture here: a drag on empty space is a view PAN
    // (owned by useCanvasZoom on the scroll container, our ancestor). Capturing
    // would steal the pointer stream and run a competing gesture. We only
    // record the press origin so pointerup can tell a click from a drag
    // (drag == pan, always).
    setDrag({
      pointerId: e.pointerId,
      kind: "backdrop-press",
      startClient: { x: e.clientX, y: e.clientY },
      startFx: c.fx,
      startFy: c.fy,
      curFx: c.fx,
      curFy: c.fy,
      shiftKey: e.shiftKey,
    });
  }

  function onBackdropPointerMove(e: React.PointerEvent<HTMLDivElement>): void {
    if (
      drag === null ||
      drag.kind !== "backdrop-press" ||
      drag.pointerId !== e.pointerId
    )
      return;
    const c = clientToFigure(e);
    if (c === null) return;
    setDrag({ ...drag, curFx: c.fx, curFy: c.fy });
  }

  function onBackdropPointerUp(e: React.PointerEvent<HTMLDivElement>): void {
    if (
      drag === null ||
      drag.kind !== "backdrop-press" ||
      drag.pointerId !== e.pointerId
    )
      return;
    // Use the most recent pointer position from this event; falls back to
    // the last move's stored coords if the up event somehow has no client
    // coords. We compute "did the pointer move" here (instead of in
    // onBackdropPointerMove + state) so the test harness's synchronous
    // fireEvent flow is reliable: pointermove's setDrag may not have
    // committed by the time pointerup runs.
    const c = clientToFigure(e);
    const endFx = c?.fx ?? drag.curFx;
    const endFy = c?.fy ?? drag.curFy;
    const { x, y } = drag.startClient ?? { x: e.clientX, y: e.clientY };
    setDrag(null);
    // A moved press was a view pan (handled by useCanvasZoom) — do nothing,
    // and crucially DON'T clear the selection. Only a genuine click acts.
    if (isDrag(e.clientX - x, e.clientY - y)) return;
    clickBackground(endFx, endFy, drag.shiftKey === true);
  }

  /**
   * Shift keeps the selection. The click is forwarded to what is underneath:
   * GridCells's onClick never fires because the backdrop is the topmost
   * hit-target, over empty and hidden panels, gaps and gutters.
   */
  function clickBackground(fx: number, fy: number, isShift: boolean): void {
    if (!isShift) onSelectionChange(clearSelection());
    const target = gridHitAt?.(fx, fy);
    if (target?.kind === "panel") {
      if (isShift) onPanelShiftClick?.(target.panelId);
      else onPanelClick?.(target.panelId);
    } else if (target?.kind === "gap") {
      onHoleClick?.(target.row, target.col);
    } else if (!isShift) onBackgroundClick?.();
  }

  // -------------------------------------------------------------------
  // SELECT TOOL — per-annotation hit-rects.
  // -------------------------------------------------------------------

  function onHitPointerDown(
    e: React.PointerEvent<HTMLDivElement>,
    a: UserAnno,
  ): void {
    if (spaceHeld) return;
    if (e.button !== 0) return;
    e.stopPropagation();
    const c = clientToFigure(e);
    if (c === null) return;
    // Selection-set update first, before the drag bookkeeping.
    //
    // - Shift-click toggles the anno in/out of the set. Out of it only on
    //   release: Shift also switches snapping off in a drag.
    // - Plain click on an anno already in the set: keep the set intact so
    //   the user can drag the whole group. (We do NOT collapse to single-
    //   select here — that would defeat the whole point of multi-select.)
    // - Plain click on an anno not in the set: replace the set with this id.
    let nextSelection = selectedAnnotationIds;
    const inSet = selectedAnnotationIds.has(a.id);
    if (!inSet) {
      nextSelection = e.shiftKey
        ? addToSelection(selectedAnnotationIds, a.id)
        : replaceSelection(a.id);
      onSelectionChange(nextSelection);
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    // Bulk drag setup: snapshot every selected anno so each pointermove
    // can apply the same dx/dy delta to its own start coordinates.
    let bulkSnapshots: Map<string, UserAnno> | undefined;
    if (nextSelection.size > 1 && nextSelection.has(a.id)) {
      bulkSnapshots = new Map();
      for (const id of nextSelection) {
        const ann = figure.annotations.find(
          (x): x is UserAnno => x.id === id && isUserAnno(x),
        );
        if (ann !== undefined) bulkSnapshots.set(id, ann);
      }
    }
    // Snap-source bbox: union of all moving rects (single or bulk).
    // Letters never participate in drag, so excludeIds == the moving
    // anno + its bulk siblings only.
    let startBbox: { x: number; y: number; w: number; h: number } | undefined;
    let excludeIds: ReadonlySet<string> | undefined;
    if (bulkSnapshots !== undefined) {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      const ids = new Set<string>();
      for (const [id, snap] of bulkSnapshots) {
        ids.add(id);
        const b = annotationRect(snap, hit);
        if (b === null) continue;
        if (b.x < minX) minX = b.x;
        if (b.y < minY) minY = b.y;
        if (b.x + b.w > maxX) maxX = b.x + b.w;
        if (b.y + b.h > maxY) maxY = b.y + b.h;
      }
      if (Number.isFinite(minX)) {
        startBbox = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
      }
      excludeIds = ids;
    } else {
      const b = annotationRect(a, hit);
      if (b !== null) startBbox = b;
      excludeIds = new Set([a.id]);
    }
    lastSnapBucketRef.current = null;
    setGuidelines([]);
    setDrag({
      pointerId: e.pointerId,
      kind: "move",
      startFx: c.fx,
      startFy: c.fy,
      curFx: c.fx,
      curFy: c.fy,
      movingId: a.id,
      startAnno: a,
      ...(inSet && e.shiftKey ? { deselectOnClick: a.id } : {}),
      ...(bulkSnapshots !== undefined ? { bulkSnapshots } : {}),
      ...(startBbox !== undefined ? { startBbox } : {}),
      ...(excludeIds !== undefined ? { excludeIds } : {}),
    });
  }

  /**
   * Build a SnapRect list from the figure for spec-14 alignment
   * guidelines. Includes user-annos AND derived letters (letters are
   * valid alignment targets — see spec 14 "What snaps to what"), but
   * excludes any id in `excludeIds` (the moving anno + its
   * bulk-selection siblings).
   */
  function buildSnapCandidates(excludeIds: ReadonlySet<string>): SnapRect[] {
    const out: SnapRect[] = letterRects(hit).filter(
      (letter) => !excludeIds.has(letter.id),
    );
    for (const a of figure.annotations) {
      if (excludeIds.has(a.id) || !isUserAnno(a)) continue;
      const b = annotationRect(a, hit);
      if (b !== null) out.push({ id: a.id, ...b });
    }
    return out;
  }

  /** A scale bar has a corner instead of a point, so it jumps to the nearest. */
  function dragScaleBar(
    start: Extract<UserAnno, { kind: "scalebar" }>,
    dx: number,
    dy: number,
  ): void {
    const now = figure.annotations.find((a) => a.id === start.id);
    if (now?.kind !== "scalebar") return;
    const began = scaleBarLook(figure.globalStyle, start).corner;
    // A long bar has its middle near the picture's: brought back to where it
    // was, it must not jump.
    const nearest = isDrag(dx * figToCssX, dy * figToCssY)
      ? nearestCorner(start, dx, dy, hit)
      : began;
    if (nearest === null) return;
    // Back where it began, a bar that followed the figure's corner still does.
    const corner = nearest === began ? start.style?.corner : nearest;
    if (corner === now.style?.corner) return;
    dispatch(setOwnStyle([start.id], { corner }));
  }

  /** Until then a press is a click, which moves, resizes and turns nothing. */
  function becomesDrag(
    press: DragState,
    { fx, fy }: { fx: number; fy: number },
  ): boolean {
    if (hasMoved.current) return true;
    const dxCss = (fx - press.startFx) * figToCssX;
    const dyCss = (fy - press.startFy) * figToCssY;
    hasMoved.current = isDrag(dxCss, dyCss);
    return hasMoved.current;
  }

  function onHitPointerMove(e: React.PointerEvent<HTMLDivElement>): void {
    if (drag === null || drag.kind !== "move" || drag.pointerId !== e.pointerId)
      return;
    const c = clientToFigure(e);
    if (c === null) return;
    if (!becomesDrag(drag, c)) return;
    const rawDx = c.fx - drag.startFx;
    const rawDy = c.fy - drag.startFy;
    if (drag.startAnno?.kind === "scalebar" && !drag.bulkSnapshots) {
      dragScaleBar(drag.startAnno, rawDx, rawDy);
      return;
    }
    // Spec 14: alignment guidelines + soft snap. We always compute the
    // snap correction (cheap pure math); Shift-held disables the
    // correction but still surfaces alignment lines so the user sees
    // what's near.
    let dx = rawDx;
    let dy = rawDy;
    if (drag.startBbox !== undefined && drag.excludeIds !== undefined) {
      const movingRect: SnapRect = {
        id: drag.movingId ?? "__moving__",
        x: drag.startBbox.x + rawDx,
        y: drag.startBbox.y + rawDy,
        w: drag.startBbox.w,
        h: drag.startBbox.h,
      };
      const candidates = buildSnapCandidates(drag.excludeIds);
      const result = snapDelta(movingRect, candidates, {
        disabled: e.shiftKey,
      });
      dx = rawDx + result.dx;
      dy = rawDy + result.dy;
      // Spec 14 perf hint: only push guideline state through React when
      // the bucketed (integer figure-px) translation changes. The snap
      // math itself runs on every pointermove (cheap pure arithmetic);
      // this gate just spares React a re-render of the SVG overlay on
      // sub-pixel cursor jitter.
      const bucketDx = Math.round(rawDx);
      const bucketDy = Math.round(rawDy);
      const last = lastSnapBucketRef.current;
      if (last === null || last.dx !== bucketDx || last.dy !== bucketDy) {
        lastSnapBucketRef.current = { dx: bucketDx, dy: bucketDy };
        setGuidelines(result.guidelines);
      }
    }
    if (drag.bulkSnapshots !== undefined) {
      // Bulk drag: dispatch one UPDATE_ANNOTATION per selected anno using
      // its own snapshot. Per-anno re-anchoring still happens inside
      // movePatch — each anno may sit on a different image/panel.
      for (const [id, snapshot] of drag.bulkSnapshots) {
        const patch = movePatch(snapshot, dx, dy, hit);
        if (patch !== null) dispatch(updateAnnotation(id, patch));
      }
      return;
    }
    const start = drag.startAnno;
    if (start === undefined || drag.movingId === undefined) return;
    const patch = movePatch(start, dx, dy, hit);
    if (patch !== null) {
      dispatch(updateAnnotation(drag.movingId, patch));
    }
  }

  function onHitPointerUp(e: React.PointerEvent<HTMLDivElement>): void {
    if (drag === null || drag.kind !== "move" || drag.pointerId !== e.pointerId)
      return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDrag(null);
    setGuidelines([]);
    lastSnapBucketRef.current = null;
    onCommit?.();
    if (e.type !== "pointerup") return;
    if (drag.deselectOnClick !== undefined && !hasMoved.current) {
      onSelectionChange(
        removeFromSelection(selectedAnnotationIds, drag.deselectOnClick),
      );
    }
    // Who picks a label up is done placing.
    if (activeTool !== "select") onToolAutoReturn?.();
  }

  // -------------------------------------------------------------------
  // SELECT TOOL — corner / rotation / endpoint handles.
  //
  // Corner / rotation / endpoint handles render when the matching
  // annotation kind is selected. Whole-annotation drag remains active on
  // the body hit-rect for select-mode. Handles are rendered ABOVE the
  // body hit-rect in DOM order so clicks on a handle take precedence
  // over body drag (stopPropagation also prevents the body's pointerdown
  // from firing).
  // -------------------------------------------------------------------

  // -------------------------------------------------------------------
  // SELECT TOOL — symbol corner + rotation handles.
  //
  // Symbols are center-anchored: dragging any corner grows/shrinks the
  // square symmetrically about (x, y). The rotation handle floats above
  // the top edge; we capture the initial grip angle on pointerdown so the
  // symbol doesn't jump on grab.
  // -------------------------------------------------------------------

  function onSymbolCornerPointerDown(
    e: React.PointerEvent<HTMLDivElement>,
    a: SymbolAnnotation,
    _corner: "tl" | "tr" | "bl" | "br",
  ): void {
    if (spaceHeld) return;
    if (e.button !== 0) return;
    e.stopPropagation();
    onSelectionChange(replaceSelection(a.id));
    const c = clientToFigure(e);
    if (c === null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({
      pointerId: e.pointerId,
      kind: "symbol-corner",
      startFx: c.fx,
      startFy: c.fy,
      curFx: c.fx,
      curFy: c.fy,
      movingId: a.id,
      startAnno: a,
    });
  }

  function onSymbolCornerPointerMove(
    e: React.PointerEvent<HTMLDivElement>,
  ): void {
    if (
      drag === null ||
      drag.kind !== "symbol-corner" ||
      drag.pointerId !== e.pointerId
    ) {
      return;
    }
    const c = clientToFigure(e);
    if (c === null) return;
    const start = drag.startAnno;
    if (
      start === undefined ||
      start.kind !== "symbol" ||
      drag.movingId === undefined
    ) {
      return;
    }
    if (!becomesDrag(drag, c)) return;
    // Center-anchored resize: the half-extent grows by as much as the pointer
    // went away from the center. Symmetric grow from the center matches the
    // model's per-symbol center anchor (unlike box, which anchors at a corner).
    // The handles of a small symbol lie outside it, so the distance itself
    // would make it jump.
    const reach = (fx: number, fy: number): number =>
      Math.max(Math.abs(fx - start.x), Math.abs(fy - start.y));
    const grown = reach(c.fx, c.fy) - reach(drag.startFx, drag.startFy);
    const half = Math.max(MIN_SYMBOL_DIM / 2, start.sizePx / 2 + grown);
    const patch: Partial<SymbolAnnotation> = { sizePx: half * 2 };
    dispatch(updateAnnotation(drag.movingId, patch));
  }

  function onSymbolCornerPointerUp(
    e: React.PointerEvent<HTMLDivElement>,
  ): void {
    if (
      drag === null ||
      drag.kind !== "symbol-corner" ||
      drag.pointerId !== e.pointerId
    ) {
      return;
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDrag(null);
    onCommit?.();
  }

  function onSymbolRotatePointerDown(
    e: React.PointerEvent<HTMLDivElement>,
    a: SymbolAnnotation,
  ): void {
    if (spaceHeld) return;
    if (e.button !== 0) return;
    e.stopPropagation();
    onSelectionChange(replaceSelection(a.id));
    const c = clientToFigure(e);
    if (c === null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    // The handle sits above the top edge, so the initial pointer-to-center
    // angle is roughly -90°. Capture that baseline so the symbol's existing
    // rotationDeg is preserved on grab — only pointer movement after the
    // grab feeds rotation deltas.
    const startGripAngleRad = Math.atan2(c.fy - a.y, c.fx - a.x);
    setDrag({
      pointerId: e.pointerId,
      kind: "symbol-rotate",
      startFx: c.fx,
      startFy: c.fy,
      curFx: c.fx,
      curFy: c.fy,
      movingId: a.id,
      startAnno: a,
      startRotationDeg: a.rotationDeg,
      startGripAngleRad,
    });
  }

  function onSymbolRotatePointerMove(
    e: React.PointerEvent<HTMLDivElement>,
  ): void {
    if (
      drag === null ||
      drag.kind !== "symbol-rotate" ||
      drag.pointerId !== e.pointerId
    ) {
      return;
    }
    const c = clientToFigure(e);
    if (c === null) return;
    const start = drag.startAnno;
    if (
      start === undefined ||
      start.kind !== "symbol" ||
      drag.movingId === undefined
    ) {
      return;
    }
    if (
      drag.startRotationDeg === undefined ||
      drag.startGripAngleRad === undefined
    ) {
      return;
    }
    if (!becomesDrag(drag, c)) return;
    const currentAngleRad = Math.atan2(c.fy - start.y, c.fx - start.x);
    const deltaRad = currentAngleRad - drag.startGripAngleRad;
    const rotationDeg = drag.startRotationDeg + (deltaRad * 180) / Math.PI;
    const patch: Partial<SymbolAnnotation> = { rotationDeg };
    dispatch(updateAnnotation(drag.movingId, patch));
  }

  function onSymbolRotatePointerUp(
    e: React.PointerEvent<HTMLDivElement>,
  ): void {
    if (
      drag === null ||
      drag.kind !== "symbol-rotate" ||
      drag.pointerId !== e.pointerId
    ) {
      return;
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDrag(null);
    onCommit?.();
  }

  // -------------------------------------------------------------------
  // SCALEBAR POPOVER COMMIT
  // -------------------------------------------------------------------

  function commitScalebar(length: BarLength): void {
    if (pendingScalebar === null) return;
    const { panelId, offered } = pendingScalebar;
    // The next bar is offered this length.
    if (
      length.lengthValue !== offered?.lengthValue ||
      length.lengthUnit !== offered.lengthUnit
    ) {
      onNextBarLengthChange(length);
    }
    const bar = newScaleBar(panelId, nextBarLength, hit, length);
    if (bar !== null) dispatch(addAnnotation(bar));
    if (!pendingScalebar.keepArmed) onToolAutoReturn?.();
    setPendingScalebar(null);
  }

  // -------------------------------------------------------------------
  // PENDING TEXT — inline input
  // -------------------------------------------------------------------

  // Spaces at the start can be an indent. At the end nobody sees them.
  const typedText = pendingTextValue.trimEnd();
  const { text: textStyle } = figure.globalStyle;
  const typedOn = groundFor(textStyle.color);
  const placedText = figure.annotations.find(
    (a): a is TextAnnotation => a.id === pendingText?.id && a.kind === "text",
  );

  function settleText(how: "stay" | "leave"): void {
    if (pendingText === null) return;
    const { id, fx, fy, keepArmed } = pendingText;
    const text = { ...newText(fx, fy, typedText, hit), id };
    if (placedText === undefined) {
      if (typedText !== "") dispatch(addAnnotation(text));
    } else if (typedText === "") {
      dispatch(removeAnnotation(id));
    } else {
      // It is in the figure since a save, and can have moved with its picture.
      const {
        x: _x,
        y: _y,
        anchor: _a,
        imageId: _i,
        panelId: _p,
        ...words
      } = text;
      const next = { ...placedText, ...words };
      if (!sameValue(next, placedText)) {
        dispatch(updateAnnotation(id, next));
        onCommit?.();
      }
    }
    if (how === "stay") return;
    if (typedText !== "" && !keepArmed) onToolAutoReturn?.();
    setPendingText(null);
  }

  /** With Enter. A click elsewhere selects what it hits. */
  function finishTextAndSelect(): void {
    settleText("leave");
    if (pendingText !== null && typedText !== "") {
      onSelectionChange(replaceSelection(pendingText.id));
    }
  }

  // For the tool-change effect, which must not depend on what is typed: it
  // would reset the layer on every key.
  const finishTextRef = useRef<() => void>(() => undefined);
  finishTextRef.current = () => settleText("leave");

  function changeText(command: "undo" | "redo"): void {
    textInputRef.current?.focus();
    changeTyping(command);
  }

  useOpenField(
    pendingText === null
      ? null
      : {
          isUnsaved: typedText !== (placedText?.text ?? ""),
          settle: settleText,
          undo: () => {
            if (pendingTextValue === "") settleText("leave");
            else changeText("undo");
          },
          redo: () => changeText("redo"),
          cancel: () => setPendingText(null),
          owns: (target) => target === textInputRef.current,
        },
  );

  // -------------------------------------------------------------------
  // RENDER
  // -------------------------------------------------------------------

  // Find the selected annotations. `selected` is the legacy "exactly one"
  // value used by kind-specific handles + the delete button; `selectedList`
  // is every annotation in the set, used for the group bbox.
  const selected: UserAnno | undefined =
    selectedAnnotationId !== null
      ? figure.annotations.find(
          (a): a is UserAnno => a.id === selectedAnnotationId && isUserAnno(a),
        )
      : undefined;
  const selectedBounds =
    selected !== undefined ? annotationRect(selected, hit) : null;
  const selectedList: UserAnno[] = [];
  if (selectedAnnotationIds.size > 0) {
    for (const a of figure.annotations) {
      if (selectedAnnotationIds.has(a.id) && isUserAnno(a))
        selectedList.push(a);
    }
  }
  const selectedBoundsList = selectedList.flatMap((a) => {
    const b = annotationRect(a, hit);
    return b !== null ? [b] : [];
  });
  // Group bbox shown only when > 1 annotation is selected. Aggregates the
  // per-anno bounds into a single rectangle in figure-px.
  let groupBounds: { x: number; y: number; w: number; h: number } | null = null;
  if (selectedBoundsList.length > 1) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const b of selectedBoundsList) {
      if (b.x < minX) minX = b.x;
      if (b.y < minY) minY = b.y;
      if (b.x + b.w > maxX) maxX = b.x + b.w;
      if (b.y + b.h > maxY) maxY = b.y + b.h;
    }
    groupBounds = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }

  // In CSS px, from the middle of a selected symbol to its corner handles.
  const handleOffset =
    selected?.kind === "symbol"
      ? Math.max(MIN_HANDLE_OFFSET_PX, (selected.sizePx / 2) * figToCssX)
      : 0;

  /**
   * Outside the top right corner, or the top left one where the figure ends.
   * It is beside the corner handle, not above it, so that it can come down at
   * the figure's top edge without covering the handle.
   */
  function deleteButtonPosition(): { left: number; top: number } {
    const b = selectedBounds ?? { x: 0, y: 0, w: 0, h: 0 };
    const middle = (b.x + b.w / 2) * figToCssX;
    const toSide = Math.max(handleOffset, (b.w / 2) * figToCssX);
    const toTop = Math.max(handleOffset, (b.h / 2) * figToCssY);
    const outward = DELETE_BUTTON_SIDE_GAP_PX + DELETE_BUTTON_PX;
    const rightmost = cssW + VISIBLE_MARGIN_PX - DELETE_BUTTON_PX;
    const beyondRight = middle + toSide + DELETE_BUTTON_SIDE_GAP_PX;
    const beyondLeft = middle - toSide - outward;
    // A label as wide as the figure has no room beyond either corner.
    const withinRight = Math.min(rightmost, middle + toSide - outward);
    const top =
      (b.y + b.h / 2) * figToCssY -
      toTop -
      DELETE_BUTTON_TOP_GAP_PX -
      DELETE_BUTTON_PX;
    return {
      left:
        beyondRight <= rightmost
          ? beyondRight
          : beyondLeft >= -VISIBLE_MARGIN_PX
            ? beyondLeft
            : withinRight,
      top: Math.max(-VISIBLE_MARGIN_PX, top),
    };
  }

  // Layer-level pointer-events: auto when in a creation tool, none otherwise.
  // In select mode, the per-annotation hit-rects re-enable pointer-events.
  const layerPE: React.CSSProperties["pointerEvents"] =
    activeTool === "select" ? "none" : "auto";

  // Cursor hint per tool.
  const cursor =
    activeTool === "text"
      ? "text"
      : activeTool === "symbol"
        ? "crosshair"
        : activeTool === "scalebar"
          ? "cell"
          : "default";

  // The canvas keeps its proportions, so one scale does for both directions.
  const areas = clickAreas(hit, cssToFigX);

  function select(id: string, isShift: boolean): void {
    if (!isShift) onSelectionChange(replaceSelection(id));
    else if (selectedAnnotationIds.has(id)) {
      onSelectionChange(removeFromSelection(selectedAnnotationIds, id));
    } else onSelectionChange(addToSelection(selectedAnnotationIds, id));
  }

  useImperativeHandle(handle, () => ({
    openTextAt: (fx, fy) =>
      setPendingText({ id: newAnnoId(), fx, fy, keepArmed: true }),
    clickAt: (fx, fy, isShift) => {
      const isHere = (r: PanelRect): boolean => rectContains(r, fx, fy);
      const label =
        areas.annotations.filter(({ rect }) => isHere(rect)).at(-1)
          ?.annotation ?? areas.letters.filter(isHere).at(-1);
      if (label !== undefined) select(label.id, isShift);
      else if (!backdropHoles().some(isHere)) {
        clickBackground(fx, fy, isShift);
      }
    },
  }));

  /**
   * In figure px. What lies there gets the press itself:
   * - every picture, whose native drag moves it without selecting it first. The
   *   labels over it are reached by their own areas;
   * - the button in the middle of an empty panel, which opens the file picker.
   *   Hidden panels are in no part of `figure`;
   * - the dividers.
   */
  function backdropHoles(): PanelRect[] {
    const inPanels = figure.panels.flatMap((p) => {
      const rect = panelRectsById.get(p.panelId ?? "");
      if (rect === undefined) return [];
      return [p.kind === "image" ? rect : browseZoneRect(rect)];
    });
    return [...inPanels, ...(dividerRects ?? [])];
  }

  // Letters (derived) can be clicked to select them (spec 08), but not dragged
  // or resized, so the gesture is select-only.
  function onLetterHitPointerDown(
    e: React.PointerEvent<HTMLDivElement>,
    letterId: string,
  ): void {
    if (spaceHeld) return;
    if (e.button !== 0) return;
    e.stopPropagation();
    select(letterId, e.shiftKey);
    if (activeTool !== "select") onToolAutoReturn?.();
  }

  // -------------------------------------------------------------------
  // IMAGE-DROP PASSTHROUGH
  // -------------------------------------------------------------------
  // The layer sits on top of GridCells (zIndex: 3) and is the topmost
  // hit-target across the canvas. Without explicit drag handlers the
  // browser rejects drops here (no preventDefault on dragover) and the
  // panel underneath never sees them. Forward by hit-testing
  // panelRectsById against the cursor in figure-px.
  function clientToFigurePoint(
    e: React.DragEvent<HTMLDivElement>,
  ): { fx: number; fy: number } | null {
    const el = ref.current;
    if (el === null) return null;
    const r = el.getBoundingClientRect();
    return {
      fx: (e.clientX - r.left) * cssToFigX,
      fy: (e.clientY - r.top) * cssToFigY,
    };
  }
  function onLayerDragOver(e: React.DragEvent<HTMLDivElement>): void {
    if (onImageDrop === undefined) return;
    if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (onImageDragHoverChange !== undefined) {
      const pt = clientToFigurePoint(e);
      onImageDragHoverChange(
        pt === null ? null : panelAt(panelRectsById, pt.fx, pt.fy),
      );
    }
  }
  // No dragleave→null clear. During a native drag the browser arbitrates the
  // event target between this layer's backdrop and the GridCells panels beneath
  // it (a SIBLING layer, not a descendant) on nearly every event — even with a
  // stationary cursor. A `contains(relatedTarget)` guard can't tell that apart
  // from a real canvas-exit, so it fired `null` on every swing and the preview
  // toggled target→null→target = flicker. `onLayerDragOver` already reports the
  // true target on every move (including null over a gutter via hit-test), and
  // the preview is gated on `dragSource !== null`, which `drop`/`dragend` clear.
  // So dragleave has nothing left to do.
  function onLayerDrop(e: React.DragEvent<HTMLDivElement>): void {
    if (onImageDrop === undefined) return;
    if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
    e.preventDefault();
    const from = parseDrag(e.dataTransfer.getData(DRAG_MIME));
    if (from === null) return;
    const pt = clientToFigurePoint(e);
    if (pt === null) return;
    const targetPanelId = panelAt(panelRectsById, pt.fx, pt.fy);
    if (targetPanelId === null) return;
    onImageDrop({ from, targetPanelId });
  }

  // Same passthrough idea, for native dblclick: GridCells's per-panel
  // onDoubleClick is bypassed because this layer (or its select-mode
  // backdrop) is the topmost hit-target. Hit-test against panelRectsById
  // and forward to the parent.
  function onLabelDoubleClick(e: React.MouseEvent, id: string): void {
    // The picture below must not be framed.
    e.stopPropagation();
    // A browser sends it also when the second press was a drag. Nothing drags a
    // letter, so for one only the way of the pointer tells.
    const { x, y } = pressedAt.current ?? { x: e.clientX, y: e.clientY };
    if (hasMoved.current || isDrag(e.clientX - x, e.clientY - y)) return;
    onOpenLabel?.(id);
  }

  function onLayerDoubleClick(e: React.MouseEvent<HTMLDivElement>): void {
    if (onPanelDoubleClick === undefined) return;
    const el = ref.current;
    if (el === null) return;
    const r = el.getBoundingClientRect();
    const fx = (e.clientX - r.left) * cssToFigX;
    const fy = (e.clientY - r.top) * cssToFigY;
    const targetPanelId = panelAt(panelRectsById, fx, fy);
    if (targetPanelId === null) return;
    onPanelDoubleClick(targetPanelId);
  }

  return (
    <div
      ref={ref}
      data-testid="annotation-layer"
      data-active-tool={activeTool}
      onPointerDownCapture={(e) => {
        hasMoved.current = false;
        pressedAt.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerDown={onLayerPointerDown}
      onPointerUp={onLayerPointerUp}
      onPointerCancel={onLayerPointerUp}
      onDragOver={onLayerDragOver}
      onDrop={onLayerDrop}
      onDoubleClick={onLayerDoubleClick}
      style={{
        position: "absolute",
        inset: 0,
        width: cssW,
        height: cssH,
        pointerEvents: layerPE,
        cursor,
        // Above the GridCells overlay (which uses pointerEvents: none on its
        // wrapper) and above PanelInteractionLayer (zIndex: 2). When the tool
        // is "select", we remain pointer-transparent so PanelInteractionLayer
        // still receives wheel/drag for pan/zoom.
        zIndex: 3,
        touchAction: activeTool === "select" ? "auto" : "none",
      }}
    >
      {/* Backdrop in select mode: on pointerup, a "click" (no movement
          of a drag) clears the annotation selection (or
          preserves it on shift) and forwards the click to onPanelClick /
          onHoleClick; a real drag was a viewport pan and does nothing
          here.

          The backdrop carves holes where the grid itself takes the press
          (`backdropHoles`). SelectedPanelHandles sits at a higher zIndex,
          so corner handles win hits regardless.

          When no panel is occupied the backdrop is one full-coverage
          div with the legacy testid. */}
      {(() => {
        if (activeTool !== "select") return null;
        const stripStyle = {
          position: "absolute" as const,
          pointerEvents: "auto" as const,
          background: "transparent",
          // The backdrop covers pannable background (gutters, empty panels).
          cursor: "grab",
        };
        const handlers = {
          onPointerDown: onBackdropPointerDown,
          onPointerMove: onBackdropPointerMove,
          onPointerUp: onBackdropPointerUp,
          onPointerCancel: onBackdropPointerUp,
        };
        const holes = backdropHoles().map((r) => ({
          x: r.x * figToCssX,
          y: r.y * figToCssY,
          w: r.w * figToCssX,
          h: r.h * figToCssY,
        }));
        if (holes.length === 0) {
          return (
            <div
              data-testid="annotation-backdrop"
              {...handlers}
              style={{
                position: "absolute",
                inset: 0,
                pointerEvents: "auto",
                background: "transparent",
                cursor: "grab",
              }}
            />
          );
        }
        const strips = carveBackdropStrips(cssW, cssH, holes);
        return (
          <>
            {strips.map((s, i) => (
              <div
                key={i}
                data-testid={`annotation-backdrop-strip-${i}`}
                {...handlers}
                style={{
                  ...stripStyle,
                  left: s.x,
                  top: s.y,
                  width: s.w,
                  height: s.h,
                }}
              />
            ))}
          </>
        );
      })()}

      {/* Letter hit-rects (spec 08). Click selects; no drag/move.
          Before the annotations, which are painted on top of them. */}
      {areas.letters.map((b) => (
        <div
          key={`hit-${b.id}`}
          data-testid={`anno-hit-${b.id}`}
          data-interactive="true"
          onPointerDown={(e) => onLetterHitPointerDown(e, b.id)}
          onDoubleClick={(e) => onLabelDoubleClick(e, b.id)}
          style={{
            position: "absolute",
            left: b.x * figToCssX,
            top: b.y * figToCssY,
            width: b.w * figToCssX,
            height: b.h * figToCssY,
            pointerEvents: "auto",
            cursor: "pointer",
            background: "transparent",
          }}
        />
      ))}

      {/* Per-annotation hit-rects. Rendered in every tool so that clicks on an
          existing annotation always select (and never create a new one nearby).
          The hit-rect's onPointerDown stops propagation, so the layer's
          creation-tool pointerdown never fires for these clicks. */}
      {areas.annotations.map(({ annotation: a, rect: b }) => (
        <div
          key={`hit-${a.id}`}
          data-testid={`anno-hit-${a.id}`}
          data-interactive="true"
          onPointerDown={(e) => onHitPointerDown(e, a)}
          onPointerMove={onHitPointerMove}
          onPointerUp={onHitPointerUp}
          onPointerCancel={onHitPointerUp}
          onDoubleClick={(e) => onLabelDoubleClick(e, a.id)}
          style={{
            position: "absolute",
            left: b.x * figToCssX,
            top: b.y * figToCssY,
            width: b.w * figToCssX,
            height: b.h * figToCssY,
            pointerEvents: "auto",
            cursor: "move",
            background: "transparent",
          }}
        />
      ))}

      {/* Letter selection chrome — dashed outline around the letter when
          selected. Letters appear in `selectedAnnotationIds` alongside user
          annotations; we paint chrome here separately because letter rects
          aren't computed via `annotationRect`. */}
      {areas.letters
        .filter((b) => selectedAnnotationIds.has(b.id))
        .map((b) => (
          <div
            key={`chrome-${b.id}`}
            data-testid={`anno-selection-chrome-${b.id}`}
            style={{
              position: "absolute",
              left: b.x * figToCssX - 2,
              top: b.y * figToCssY - 2,
              width: b.w * figToCssX + 4,
              height: b.h * figToCssY + 4,
              pointerEvents: "none",
              border: "2px dashed var(--c-select-stroke)",
              boxSizing: "border-box",
            }}
          />
        ))}

      {/* Selection chrome — dashed outline per selected annotation. Loops
          across the full selection set so multi-select shows every member. */}
      {areas.annotations
        .filter(({ annotation }) => selectedAnnotationIds.has(annotation.id))
        .map(({ annotation, rect: b }) => (
          <div
            key={`chrome-${annotation.id}`}
            data-testid={`anno-selection-chrome-${annotation.id}`}
            style={{
              position: "absolute",
              left: b.x * figToCssX - 2,
              top: b.y * figToCssY - 2,
              width: b.w * figToCssX + 4,
              height: b.h * figToCssY + 4,
              pointerEvents: "none",
              border: "2px dashed var(--c-select-stroke)",
              boxSizing: "border-box",
            }}
          />
        ))}

      {/* Alignment guidelines (spec 14). Rendered as a single SVG that
          sits above all annotation chrome but never captures pointer
          events. Lines disappear at pointerup (state cleared in
          onHitPointerUp). Coordinates are figure-px translated to CSS
          via figToCssX/Y. */}
      {guidelines.length > 0 && (
        <svg
          data-testid="anno-guidelines"
          width={cssW}
          height={cssH}
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            zIndex: 7,
            overflow: "visible",
          }}
        >
          {guidelines.map((g, i) => {
            if (g.axis === "x") {
              const x = g.pos * figToCssX;
              return (
                <line
                  key={`gl-x-${g.otherId}-${String(g.pos)}-${String(i)}`}
                  className="anno-guideline"
                  data-testid="anno-guideline"
                  data-axis="x"
                  x1={x}
                  x2={x}
                  y1={g.start * figToCssY}
                  y2={g.end * figToCssY}
                />
              );
            }
            const y = g.pos * figToCssY;
            return (
              <line
                key={`gl-y-${g.otherId}-${String(g.pos)}-${String(i)}`}
                className="anno-guideline"
                data-testid="anno-guideline"
                data-axis="y"
                x1={g.start * figToCssX}
                x2={g.end * figToCssX}
                y1={y}
                y2={y}
              />
            );
          })}
        </svg>
      )}

      {/* Group bbox — shown only when more than one annotation is selected.
          A faint accent stroke around the union of all selected anno bounds.
          Helps the user see "what set is currently selected" at a glance. */}
      {groupBounds !== null && (
        <div
          data-testid="anno-group-bbox"
          style={{
            position: "absolute",
            left: groupBounds.x * figToCssX - 6,
            top: groupBounds.y * figToCssY - 6,
            width: groupBounds.w * figToCssX + 12,
            height: groupBounds.h * figToCssY + 12,
            pointerEvents: "none",
            border: "1px solid var(--c-select-stroke)",
            boxSizing: "border-box",
          }}
        />
      )}

      {/* Symbol corner + rotation handles (only when a selected symbol exists). */}
      {activeTool === "select" &&
        selected !== undefined &&
        selected.kind === "symbol" && (
          <>
            {(
              [
                ["tl", -1, -1, "nwse-resize"],
                ["tr", 1, -1, "nesw-resize"],
                ["bl", -1, 1, "nesw-resize"],
                ["br", 1, 1, "nwse-resize"],
              ] as const
            ).map(([corner, toRight, toBottom, cur]) => (
              <div
                key={`symbol-handle-${corner}`}
                className="corner-handle"
                data-testid={`anno-symbol-handle-${corner}`}
                data-handle-of={selected.id}
                data-interactive="true"
                onPointerDown={(e) =>
                  onSymbolCornerPointerDown(e, selected, corner)
                }
                onPointerMove={onSymbolCornerPointerMove}
                onPointerUp={onSymbolCornerPointerUp}
                onPointerCancel={onSymbolCornerPointerUp}
                onDoubleClick={(e) => onLabelDoubleClick(e, selected.id)}
                style={{
                  position: "absolute",
                  left:
                    selected.x * figToCssX +
                    toRight * handleOffset -
                    HANDLE_PX / 2,
                  top:
                    selected.y * figToCssY +
                    toBottom * handleOffset -
                    HANDLE_PX / 2,
                  width: HANDLE_PX,
                  height: HANDLE_PX,
                  pointerEvents: "auto",
                  cursor: cur,
                  zIndex: 4,
                }}
              />
            ))}
            {/* Rotation handle: a small disc above the top edge. */}
            <div
              className="corner-handle"
              data-testid="anno-symbol-handle-rotate"
              data-handle-of={selected.id}
              data-interactive="true"
              onPointerDown={(e) => onSymbolRotatePointerDown(e, selected)}
              onPointerMove={onSymbolRotatePointerMove}
              onPointerUp={onSymbolRotatePointerUp}
              onPointerCancel={onSymbolRotatePointerUp}
              onDoubleClick={(e) => onLabelDoubleClick(e, selected.id)}
              style={{
                position: "absolute",
                left: selected.x * figToCssX - HANDLE_PX / 2,
                top:
                  selected.y * figToCssY -
                  handleOffset -
                  ROTATE_HANDLE_GAP_PX -
                  HANDLE_PX / 2,
                width: HANDLE_PX,
                height: HANDLE_PX,
                borderRadius: "50%",
                pointerEvents: "auto",
                cursor: "grab",
                zIndex: 4,
              }}
            />
          </>
        )}

      {/* Inline text-input for the "text" tool. The pointerdown handlers
          stop propagation so a click inside the input (to focus it, place
          the cursor, or select text) doesn't bubble up to onLayerPointerDown
          and reset pendingText — which would unmount the input mid-typing. A
          double-click selects a word, and must not frame the image below.
          Focus is set imperatively in a useEffect (autoFocus races the
          opening click and silently fails). */}
      {pendingText !== null && (
        <textarea
          ref={textInputRef}
          className="new-label"
          rows={1}
          data-testid="anno-text-input"
          data-interactive="true"
          data-ground={typedOn === "either" ? undefined : typedOn}
          value={pendingTextValue}
          onChange={(e) => setPendingTextValue(e.currentTarget.value)}
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onBlur={(e) => {
            if (!isWindowSwitch(e.target)) settleText("leave");
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              finishTextAndSelect();
            } else if (e.key === "Escape") {
              e.preventDefault();
              setPendingText(null);
            }
          }}
          placeholder="Type, then Enter"
          style={{
            left: pendingText.fx * figToCssX,
            top: pendingText.fy * figToCssY,
            // In select mode the layer itself lets the mouse through.
            pointerEvents: "auto",
            // Match the eventual annotation's font/size so the user sees
            // the result roughly in place as they type.
            font: `${textStyle.italic ? "italic " : ""}${
              textStyle.bold ? "700 " : ""
            }${textStyle.sizePt}px/${lineHeight(1)} ${textStyle.font}`,
            color: textStyle.color,
          }}
        />
      )}

      {pendingScalebar !== null && (
        <ScaleBarPopover
          key={pendingScalebar.id}
          x={pendingScalebar.cssX}
          y={pendingScalebar.cssY}
          offered={
            pendingScalebar.offered ?? {
              lengthValue: null,
              lengthUnit: nextBarLength.lengthUnit,
            }
          }
          units={pendingScalebar.units}
          onAdd={commitScalebar}
          onCancel={() => setPendingScalebar(null)}
        />
      )}

      {/* Scalebar error banner: transient cue near the click for the no-op
          scalebar paths (no image / no calibration). Auto-dismissed after
          SCALEBAR_ERROR_TTL_MS. The console.warn above stays for devs. */}
      {scalebarError !== null && (
        <div
          data-testid="anno-scalebar-error"
          style={{
            position: "absolute",
            left: scalebarError.cssX,
            top: scalebarError.cssY,
            background: "var(--c-surface)",
            border: "1px solid var(--c-danger)",
            color: "var(--c-danger)",
            padding: "4px 8px",
            borderRadius: 3,
            fontSize: 11,
            pointerEvents: "none",
            boxShadow: "0 2px 6px rgba(0,0,0,0.15)",
            zIndex: 6,
            whiteSpace: "nowrap",
          }}
        >
          {scalebarError.message}
        </div>
      )}

      {/* For who doesn't know the Delete key. */}
      {selected !== undefined && (
        <button
          type="button"
          data-testid="anno-delete-chip"
          data-handle-of={selected.id}
          data-interactive="true"
          // The layer below would place an object there.
          onPointerDown={(e) => {
            if (!spaceHeld) e.stopPropagation();
          }}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={() => {
            dispatch(removeAnnotation(selected.id));
            onSelectionChange(clearSelection());
          }}
          className="anno-delete"
          style={{
            ...deleteButtonPosition(),
            width: DELETE_BUTTON_PX,
            height: DELETE_BUTTON_PX,
          }}
          title="Delete annotation (Del / Backspace)"
          aria-label="Delete annotation"
        >
          <svg viewBox="0 0 12 12" width={12} height={12} aria-hidden="true">
            <path d="M2 2 10 10M10 2 2 10" />
          </svg>
        </button>
      )}
    </div>
  );
});
