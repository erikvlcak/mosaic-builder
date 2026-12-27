export interface ClickGuard {
  /** What the press did is all: the click that follows it reaches nothing. */
  spendPress: () => void;
  remove: () => void;
}

/**
 * A browser sends a click after a press, however far the pointer moved, if both
 * ends lie on one element. Where a drag moves the view, that element moves along,
 * so it is nearly always the same. The owner of such a gesture tells the guard,
 * or everything below would have to know of the gesture.
 */
export function guardClicks(pane: HTMLElement): ClickGuard {
  let isSpent = false;
  function onPress(): void {
    isSpent = false;
  }
  function onClick(e: MouseEvent): void {
    // A key clicks without a press, and has no count.
    if (isSpent && e.detail > 0) e.stopPropagation();
  }
  pane.addEventListener("pointerdown", onPress, true);
  pane.addEventListener("click", onClick, true);
  pane.addEventListener("dblclick", onClick, true);
  return {
    spendPress: () => {
      isSpent = true;
    },
    remove: () => {
      pane.removeEventListener("pointerdown", onPress, true);
      pane.removeEventListener("click", onClick, true);
      pane.removeEventListener("dblclick", onClick, true);
    },
  };
}
