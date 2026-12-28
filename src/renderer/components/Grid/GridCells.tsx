import * as React from "react";
import { useRef } from "react";
import type { FigureState } from "../../model/figure-state";
import { cellKey } from "../../model/figure-state";
import {
  browseZoneRect,
  computeCellRects,
  computePanelRectMap,
} from "../../render/coords";
import { cellsWithoutPanel } from "../../model/panels";
import {
  type PanelInteraction,
  selectedIdOf,
  editingIdOf,
} from "../../model/panel-interaction";
import {
  DRAG_MIME,
  parseDrag,
  serializeDrag,
  type DragPayload,
} from "../../dnd/drag-payload";
import { dispatchDrop, sourcePanelOf } from "../../dnd/dispatch-drop";
import { gutterStrips, type GutterStrip } from "../../interaction/figure-hit";
import { isDrag } from "../../interaction/hit-test";
import { useSpaceHeld } from "../../interaction/InteractionContext";
import { resolvePointerDown } from "../../interaction/resolve";

export interface DropEvent {
  from: DragPayload;
  targetPanelId: string;
}

interface Props {
  state: FigureState;
  /** Figure pixel dimensions (used to compute panel rects). */
  figurePxW: number;
  figurePxH: number;
  /** Wrapper's actual rendered CSS width/height in px. */
  cssW: number;
  cssH: number;
  onDrop: (e: DropEvent) => void;
  /** Hover panel during drag, held in `DocumentView` for the ghost layer. */
  hoverPanelId: string | null;
  onHoverPanelChange: (panelId: string | null) => void;
  /** Drag source, held there for the same reason. */
  dragSource: DragPayload | null;
  onDragSourceChange: (src: DragPayload | null) => void;
  /** The cells marked for a merge, by `cellKey`. */
  selection: ReadonlySet<string>;
  onPanelShiftClick: (panelId: string) => void;
  /** Tristate: which panel (if any) is selected or editing. */
  panelInteraction: PanelInteraction;
  onPanelClick: (panelId: string) => void;
  onPanelDoubleClick: (panelId: string) => void;
  /** Click on a hole cell — restores a 1x1 panel there. */
  onHoleClick: (row: number, col: number) => void;
  /** Click on the crop badge of a panel that has a non-default crop. */
  onPanelCropBadgeClick?: (panelId: string) => void;
  /** The badge of a panel whose typed scale is yet to be checked. */
  onPanelScaleBadgeClick?: (imageId: string) => void;
  /** Panel id → its scale bar that is longer than the picture. */
  barsTooLong?: ReadonlyMap<string, string>;
  onPanelBarBadgeClick?: (annotationId: string) => void;
  /** Panel id → how many labels of its image are out of view. */
  hiddenLabels: ReadonlyMap<string, number>;
  /** Click on an empty panel's centred browse target — opens the picker. */
  onPanelBrowseClick?: (panelId: string) => void;
  /**
   * Spec 11: dispatched when the user drags a track gutter handle. weight is
   * the new value of `colWeights[index]` (or rowWeights). Only emitted in
   * uniform layout mode; the parent should ignore it otherwise. The reducer
   * clamps to MIN_TRACK_WEIGHT, so callers don't need to.
   */
  onTrackWeightChange?: (
    axis: "row" | "col",
    index: number,
    weight: number,
  ) => void;
  /** A track handle was let go: the whole drag is one undo step. */
  onTrackWeightDone?: () => void;
  /** A click on the gap between two rows or columns, which is background. */
  onGutterClick?: (isShift: boolean) => void;
}

function GridCellsImpl({
  state,
  figurePxW,
  figurePxH,
  cssW,
  cssH,
  onDrop,
  hoverPanelId,
  onHoverPanelChange,
  dragSource,
  onDragSourceChange,
  selection,
  onPanelShiftClick,
  panelInteraction,
  onPanelClick,
  onPanelDoubleClick,
  onHoleClick,
  onPanelCropBadgeClick,
  onPanelScaleBadgeClick,
  barsTooLong,
  onPanelBarBadgeClick,
  hiddenLabels,
  onPanelBrowseClick,
  onTrackWeightChange,
  onTrackWeightDone,
  onGutterClick,
}: Props): JSX.Element {
  // Read here (not inside the browse-zone button below) because hooks can't
  // live inside the state.panels.map callback.
  const spaceHeld = useSpaceHeld();

  const canDropOn = (panelId: string): boolean =>
    dragSource !== null &&
    dispatchDrop(state, { from: dragSource, targetPanelId: panelId }) !== null;
  // Its image is being dragged; the panel is dimmed. Not over a panel that
  // takes the image: there the figure is shown as it would be after the drop.
  const dimmedPanelId =
    dragSource === null || (hoverPanelId !== null && canDropOn(hoverPanelId))
      ? undefined
      : sourcePanelOf(state, dragSource)?.id;

  const selectedId = selectedIdOf(panelInteraction);
  const editingId = editingIdOf(panelInteraction);

  // Shared layout math, or the chrome drifts off the painted panels.
  const cellRects = computeCellRects(state, figurePxW, figurePxH);
  const panelRectMap = computePanelRectMap(
    state,
    state.panels,
    figurePxW,
    figurePxH,
  );
  const rects = state.panels.map(
    (p) => panelRectMap[p.id] ?? { x: 0, y: 0, w: 0, h: 0 },
  );
  const unchecked = new Set(
    state.pool.filter((i) => i.calibration?.needsCheck).map((i) => i.id),
  );
  const holes = cellsWithoutPanel(state.panels, state.rows, state.cols);

  const sx = cssW / figurePxW;
  const sy = cssH / figurePxH;

  return (
    <div
      data-testid="grid-overlay"
      style={{
        position: "absolute",
        inset: 0,
        pointerEvents: "none",
      }}
    >
      {/* Selection layer (per-cell, ignores merging — shift-click drives merge). */}
      {Array.from({ length: state.rows * state.cols }).map((_, idx) => {
        const row = Math.floor(idx / state.cols);
        const col = idx % state.cols;
        const k = cellKey(row, col);
        const sel = selection.has(k);
        const r = cellRects[row]![col]!;

        return (
          <div
            key={`sel-${k}`}
            data-testid={`cell-sel-${row}-${col}`}
            style={{
              position: "absolute",
              left: r.x * sx,
              top: r.y * sy,
              width: r.w * sx,
              height: r.h * sy,
              pointerEvents: "none",
              boxSizing: "border-box",
              outline: sel
                ? "2px solid var(--c-select-stroke)"
                : "1px dashed transparent",
              outlineOffset: -2,
              background: sel ? "var(--c-select-fill)" : "transparent",
              transition: "outline-color 80ms ease, background 80ms ease",
            }}
          />
        );
      })}

      {/* Hole cells: dashed outline + click to restore. Painted *under* the
          panel layer so a same-coord overlap (impossible by invariant, but
          safe defense) leaves the panel's chrome on top. */}
      {holes.map((hole) => {
        const r = cellRects[hole.row]![hole.col]!;
        return (
          <div
            key={`hole-${hole.row}-${hole.col}`}
            className="grid-hole"
            data-testid={`hole-${hole.row}-${hole.col}`}
            onClick={() => {
              onHoleClick(hole.row, hole.col);
            }}
            title="Click to restore this panel"
            style={{
              position: "absolute",
              left: r.x * sx,
              top: r.y * sy,
              width: r.w * sx,
              height: r.h * sy,
              pointerEvents: "auto",
              boxSizing: "border-box",
              cursor: "pointer",
            }}
          >
            <span className="grid-hole-glyph" aria-hidden>
              +
            </span>
          </div>
        );
      })}

      {/* Spec 11: track-resize handles, one per strip. A strip keeps its place
          in the list during a drag, so the index is a stable key. */}
      {onTrackWeightChange !== undefined &&
        gutterStrips(state, figurePxW, figurePxH).map((strip, i) => (
          <TrackHandle
            key={i}
            strip={strip}
            sx={sx}
            sy={sy}
            onChange={(weight) =>
              onTrackWeightChange(strip.axis, strip.index, weight)
            }
            onDone={onTrackWeightDone}
            onClick={onGutterClick}
          />
        ))}

      {state.panels.map((panel, i) => {
        const r = rects[i];
        if (r === undefined) return null;
        const occupied = panel.imageId !== undefined;
        const isHidden = panel.hidden === true;
        const barTooLong = barsTooLong?.get(panel.id);
        const hiddenCount = hiddenLabels.get(panel.id);
        const browseZone = browseZoneRect(r);
        const refusesDrag = (): boolean =>
          dragSource !== null && !canDropOn(panel.id);

        function onDragOver(e: React.DragEvent<HTMLDivElement>): void {
          if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
          e.preventDefault();
          // dragSource is the local truth during a drag; on first-cross-window
          // edge cases it may be null until the next dragstart — fall back to
          // "move" so the OS cursor doesn't lock to "no-drop" spuriously.
          e.dataTransfer.dropEffect = refusesDrag() ? "none" : "move";
          if (hoverPanelId !== panel.id) onHoverPanelChange(panel.id);
        }
        // No per-panel onDragLeave clear: over an empty panel the annotation
        // layer's backdrop sits on top and BOTH layers fire drag events, so the
        // browser interleaves this panel's dragleave (→null) with the layer's
        // dragover (→this panel) on every sub-pixel boundary crossing — the
        // preview would flicker target→null→target. `onDragOver` (from whichever
        // layer is topmost — the annotation layer over empty panels/gutters, this
        // div over occupied ones through the backdrop hole) already reports the
        // true hover every move, including null over the gutter, so a dragleave
        // clear here is redundant. onDrop/onDragEnd do the real clear.
        function onDropEvt(e: React.DragEvent<HTMLDivElement>): void {
          e.preventDefault();
          onHoverPanelChange(null);
          onDragSourceChange(null);
          const raw = e.dataTransfer.getData(DRAG_MIME);
          const from = parseDrag(raw);
          if (from === null) return;
          onDrop({ from, targetPanelId: panel.id });
        }
        // Direct image moving: dragging a placed panel picks up its IMAGE.
        // dispatchDrop resolves it to SWAP_PANELS (move when the target is
        // empty, swap when occupied).
        function onDragStart(e: React.DragEvent<HTMLDivElement>): void {
          if (panel.imageId === undefined) {
            e.preventDefault();
            return;
          }
          const payload: DragPayload = { panelId: panel.id };
          e.dataTransfer.setData(DRAG_MIME, serializeDrag(payload));
          e.dataTransfer.effectAllowed = "move";
          onDragSourceChange(payload);
        }
        function onDragEnd(): void {
          onDragSourceChange(null);
          onHoverPanelChange(null);
        }

        function onClick(e: React.MouseEvent<HTMLDivElement>): void {
          if (e.shiftKey) {
            onPanelShiftClick(panel.id);
            return;
          }
          // Fires for empty panels too — they can't be dragged but still
          // need "selected" focus for Unmerge and the keys.
          onPanelClick(panel.id);
        }

        function onDoubleClick(): void {
          if (!occupied) return;
          onPanelDoubleClick(panel.id);
        }

        const isSelected = selectedId === panel.id;
        const isEditing = editingId === panel.id;

        // Occupied panels are HTML5-draggable — drag moves the thing under
        // the cursor. Framing and the hand tool own every drag, and the
        // browser ends their pointer events once it starts one of its own.
        const draggable =
          occupied &&
          !isHidden &&
          resolvePointerDown({
            frameMode: editingId !== null,
            spaceHeld,
            button: 0,
            hit: "placed-panel",
          }) === "native-dnd";

        // editing: no outline here — FrameChrome owns Frame-mode chrome.
        // Hover outline switches to a "not allowed" treatment for invalid drops
        // (e.g., dropping an image on its own panel).
        const hoverInvalid = hoverPanelId === panel.id && refusesDrag();
        const outline =
          hoverPanelId === panel.id
            ? hoverInvalid
              ? "2px dashed var(--c-danger)"
              : "3px solid var(--c-hover-stroke)"
            : isEditing
              ? "1px dashed transparent"
              : isSelected && (occupied || isHidden)
                ? "2px solid var(--c-accent)"
                : isHidden
                  ? "1px dashed var(--c-text-faint)"
                  : "1px dashed transparent";

        // Occupied panels use the arrow (objects, as in Figma/PPT — the drag
        // affordance comes from selection + hint bar); empty panels are
        // pannable background.
        const cursor = occupied && !isHidden ? "default" : "grab";

        return (
          <div
            key={panel.id}
            // Occupied panels are interactive objects (drag = pick up the
            // image, Phase 2); empty and hidden panels are pannable
            // background — drag there pans the viewport, click selects.
            data-interactive={occupied && !isHidden ? "panel" : undefined}
            draggable={draggable}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            onDragOver={onDragOver}
            onDrop={onDropEvt}
            onClick={onClick}
            onDoubleClick={onDoubleClick}
            data-testid={`panel-${panel.row}-${panel.col}`}
            data-panel-id={panel.id}
            data-mode={
              isEditing ? "editing" : isSelected ? "selected" : undefined
            }
            data-hidden={isHidden ? "true" : undefined}
            style={{
              position: "absolute",
              left: r.x * sx,
              top: r.y * sy,
              width: r.w * sx,
              height: r.h * sy,
              pointerEvents: "auto",
              cursor,
              outline,
              outlineOffset: -2,
              transition: "outline-color 80ms ease",
              boxSizing: "border-box",
            }}
          >
            {panel.id === dimmedPanelId && (
              <div
                className="grid-panel-dragged"
                style={{ background: state.gutterColor }}
              />
            )}
            {isHidden && (
              <span className="grid-panel-hidden-badge">hidden</span>
            )}
            {panel.transform?.crop !== undefined && (
              <button
                type="button"
                className="grid-panel-crop-badge"
                data-testid={`crop-badge-${panel.row}-${panel.col}`}
                title="Adjust crop"
                aria-label="Adjust crop"
                onClick={(e) => {
                  // Stop the click from bubbling up to the panel's
                  // selection click handler — the badge is a discrete
                  // control with its own action.
                  e.stopPropagation();
                  onPanelCropBadgeClick?.(panel.id);
                }}
              >
                ✂
              </button>
            )}
            <div className="grid-panel-warnings">
              {panel.imageId !== undefined && unchecked.has(panel.imageId) && (
                <button
                  type="button"
                  className="grid-panel-warning"
                  title="The file has another size in pixels since its scale was typed"
                  onClick={(e) => {
                    // As the crop badge: not a click on the panel.
                    e.stopPropagation();
                    onPanelScaleBadgeClick?.(panel.imageId!);
                  }}
                >
                  Check scale
                </button>
              )}
              {barTooLong !== undefined && (
                <button
                  type="button"
                  className="grid-panel-warning"
                  title="The scale bar is longer than the picture, so it can't be exported. Click to change its length."
                  onClick={(e) => {
                    e.stopPropagation();
                    onPanelBarBadgeClick?.(barTooLong);
                  }}
                >
                  Scale bar too long
                </button>
              )}
              {/* No control, but it takes the mouse for its tooltip. What the
                  mouse does there bubbles to the panel, as on the image. */}
              {hiddenCount !== undefined && (
                <span
                  className="grid-panel-hidden-labels"
                  title={
                    hiddenCount === 1
                      ? "1 label is hidden, because its spot of the picture is cropped away or out of view."
                      : `${hiddenCount} labels are hidden, because their spots of the picture are cropped away or out of view.`
                  }
                >
                  {hiddenCount} {hiddenCount === 1 ? "label" : "labels"} hidden
                </span>
              )}
            </div>
            {!occupied && !isHidden && onPanelBrowseClick !== undefined && (
              <button
                type="button"
                className="panel-browse-zone"
                // The keyboard has Enter on the panel (`FigureStops`).
                tabIndex={-1}
                data-testid={`browse-zone-${panel.row}-${panel.col}`}
                aria-label={`Add image to panel at row ${panel.row + 1}, column ${panel.col + 1}`}
                title="Click to browse for an image"
                onClick={(e) => {
                  // Shift marks the panel for merging, as beside this button:
                  // the panel's own onClick does it.
                  if (e.shiftKey && !spaceHeld) return;
                  // stopPropagation must run before the spaceHeld check —
                  // otherwise a suppressed Space+click still bubbles to the
                  // panel div's onClick and selects the panel underneath.
                  e.stopPropagation();
                  // Space = hand tool: yield to the viewport pan owner. A
                  // Space+drag that starts and ends inside this button still
                  // fires a terminal click; without this guard the picker
                  // would open on top of the pan the user actually asked for.
                  if (spaceHeld) return;
                  // The second click of a double-click, whose first one can
                  // have restored this panel.
                  if (e.detail > 1) return;
                  onPanelBrowseClick(panel.id);
                }}
                style={{
                  position: "absolute",
                  // Panel-relative: the parent div is already offset by r.
                  left: (browseZone.x - r.x) * sx,
                  top: (browseZone.y - r.y) * sy,
                  width: browseZone.w * sx,
                  height: browseZone.h * sy,
                }}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Memoized so a `DocumentView` re-render that leaves GridCells's props
 * untouched (e.g. a Frame-mode transform dispatch, or the rAF-coalesced
 * drop-hover commit that only changes `hoverPanelId`) skips this subtree's
 * reconciliation.
 * Every callback prop is `useCallback`-stable there and the data props are
 * state values, so shallow comparison is correct here.
 */
export const GridCells = React.memo(GridCellsImpl);

interface TrackHandleProps {
  strip: GutterStrip;
  sx: number;
  sy: number;
  onChange: (weight: number) => void;
  onDone: (() => void) | undefined;
  onClick: ((isShift: boolean) => void) | undefined;
}

function TrackHandle({
  strip: { axis, index, rect, pairSize, pairWeight, weight },
  sx,
  sy,
  onChange,
  onDone,
  onClick,
}: TrackHandleProps): JSX.Element {
  const ref = useRef<HTMLDivElement | null>(null);
  const spaceHeld = useSpaceHeld();
  const dragRef = useRef<{
    pointerId: number;
    x: number;
    y: number;
    weight: number;
  } | null>(null);
  // Outlives the drag: the browser's click comes after the release.
  const hasMoved = useRef(false);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>): void {
    // Space = hand tool: yield to the viewport pan owner.
    if (spaceHeld) return;
    if (e.button !== 0 || ref.current === null) return;
    e.stopPropagation();
    // jsdom (used in tests) doesn't implement pointer capture; guard so unit
    // tests don't throw when synthesizing pointer events.
    if (typeof ref.current.setPointerCapture === "function") {
      ref.current.setPointerCapture(e.pointerId);
    }
    const { pointerId, clientX: x, clientY: y } = e;
    dragRef.current = { pointerId, x, y, weight };
    hasMoved.current = false;
  }
  function onPointerMove(e: React.PointerEvent<HTMLDivElement>): void {
    const drag = dragRef.current;
    if (drag?.pointerId !== e.pointerId) return;
    const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y];
    if (!hasMoved.current && !isDrag(dx, dy)) return;
    hasMoved.current = true;
    const moved = axis === "col" ? dx / sx : dy / sy;
    onChange(drag.weight + (moved / pairSize) * pairWeight);
  }
  function onPointerUp(e: React.PointerEvent<HTMLDivElement>): void {
    if (dragRef.current?.pointerId !== e.pointerId) return;
    if (
      ref.current !== null &&
      typeof ref.current.hasPointerCapture === "function" &&
      ref.current.hasPointerCapture(e.pointerId)
    ) {
      ref.current.releasePointerCapture(e.pointerId);
    }
    dragRef.current = null;
    onDone?.();
  }

  return (
    <div
      ref={ref}
      data-testid={`track-handle-${axis}-${index}`}
      data-interactive="true"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onClick={(e) => {
        if (!hasMoved.current) onClick?.(e.shiftKey);
        hasMoved.current = false;
      }}
      className={
        axis === "col"
          ? "track-handle track-handle-col"
          : "track-handle track-handle-row"
      }
      style={{
        position: "absolute",
        left: rect.x * sx,
        top: rect.y * sy,
        width: rect.w * sx,
        height: rect.h * sy,
        cursor: axis === "col" ? "col-resize" : "row-resize",
        pointerEvents: "auto",
        touchAction: "none",
        // Above the panels, whose edges it covers, and below the annotation
        // layer: a label on the gutter gets the press.
        zIndex: 1,
      }}
    />
  );
}
