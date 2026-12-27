import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import {
  MAX_PANEL_WIDTH,
  MIN_PANEL_WIDTH,
  widestPanel,
} from "../../hooks/usePanelWidth";
import { isMenuPress } from "../../interaction/hit-test";
import { clamp } from "../../render/coords";

interface Props {
  width: number;
  /** While it is dragged. */
  onDrag: (width: number) => void;
  /** Once at the end of a drag, and for each key. */
  onDone: (width: number) => void;
}

const KEY_STEP_PX = 16;

/** The panel's right edge, which changes its width (file tree, design D8). */
export function PanelEdge({ width, onDrag, onDone }: Props): JSX.Element {
  const dragRef = useRef<{
    pointerId: number;
    /** From the pointer to the edge. */
    offset: number;
    width: number;
  } | null>(null);

  function onPointerDown(e: PointerEvent<HTMLDivElement>): void {
    if (e.button !== 0 || isMenuPress(e)) return;
    // Else the edge gets the focus, and with it the arrow keys that are meant
    // for the canvas.
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      offset: limited(width) - e.clientX,
      width,
    };
  }

  function onPointerMove(e: PointerEvent): void {
    const drag = dragRef.current;
    if (drag?.pointerId !== e.pointerId) return;
    drag.width = limited(e.clientX + drag.offset);
    onDrag(drag.width);
  }

  function onPointerEnd(e: PointerEvent): void {
    const drag = dragRef.current;
    if (drag?.pointerId !== e.pointerId) return;
    dragRef.current = null;
    onDone(drag.width);
  }

  function onKeyDown(e: KeyboardEvent): void {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    // In Frame mode the arrow keys also move the image.
    e.stopPropagation();
    const step = e.key === "ArrowLeft" ? -KEY_STEP_PX : KEY_STEP_PX;
    onDone(limited(limited(width) + step));
  }

  return (
    <div
      className="panel-edge"
      role="separator"
      aria-orientation="vertical"
      aria-label="Panel width"
      aria-valuenow={width}
      aria-valuemin={MIN_PANEL_WIDTH}
      aria-valuemax={MAX_PANEL_WIDTH}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onKeyDown={onKeyDown}
    />
  );
}

function limited(width: number): number {
  const widest = widestPanel(window.innerWidth);
  return clamp(Math.round(width), MIN_PANEL_WIDTH, widest);
}
