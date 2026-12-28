/** A system lets the pointer move a little between the clicks of a double-click. */
const SAME_SPOT_PX = 8;

/** In the window, in CSS px. */
export interface Spot {
  x: number;
  y: number;
}

/**
 * For a click that takes away what lay under the pointer: the second click of a
 * double-click then reaches what appears there. This keeps it from everything.
 *
 * Only the system knows how quick a double-click is. The browser passes that on
 * as the count of the `mousedown`, and never with the `pointerdown` before it. So
 * a press at the same spot waits for its `mousedown`, and one that is a click of
 * its own is sent once more.
 */
export function dropSecondClick(first: Spot): () => void {
  let waiting: PointerEvent | null = null;
  let isSecond = false;

  function onPointerDown(e: PointerEvent): void {
    isSecond = false;
    waiting = null;
    const way = Math.hypot(e.clientX - first.x, e.clientY - first.y);
    // After a touch, the `mousedown` comes only when the finger is up again.
    if (e.button !== 0 || e.pointerType === "touch" || way > SAME_SPOT_PX) {
      remove();
      return;
    }
    waiting = e;
    e.stopPropagation();
  }
  function onMouseDown(e: MouseEvent): void {
    if (waiting === null) return;
    const { target } = waiting;
    if (e.detail > 1) {
      waiting = null;
      isSecond = true;
      e.stopPropagation();
      // The focus stays where the first click has put it.
      e.preventDefault();
      return;
    }
    remove();
    target?.dispatchEvent(new PointerEvent("pointerdown", waiting));
  }
  function onClick(e: MouseEvent): void {
    // A key clicks without a press, and has no count.
    if (isSecond && e.detail > 0) e.stopPropagation();
  }
  function remove(): void {
    window.removeEventListener("pointerdown", onPointerDown, true);
    window.removeEventListener("mousedown", onMouseDown, true);
    window.removeEventListener("click", onClick, true);
    window.removeEventListener("dblclick", onClick, true);
  }

  window.addEventListener("pointerdown", onPointerDown, true);
  window.addEventListener("mousedown", onMouseDown, true);
  window.addEventListener("click", onClick, true);
  window.addEventListener("dblclick", onClick, true);
  return remove;
}
