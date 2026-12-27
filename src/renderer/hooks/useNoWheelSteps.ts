import { useEffect } from "react";

/**
 * Chromium turns the wheel over a focused number field into steps of its
 * number, one for every event of a trackpad. Here scrolling never edits, so the
 * pane around the field scrolls instead. For the whole window, once.
 */
export function useNoWheelSteps(): void {
  useEffect(() => {
    function onWheel(e: WheelEvent): void {
      const { target } = e;
      if (e.defaultPrevented || !(target instanceof HTMLInputElement)) return;
      if (target.type !== "number" || document.activeElement !== target) return;
      e.preventDefault();
      if (e.ctrlKey) return;
      const pane = scrollPaneOf(target);
      if (pane === null) return;
      pane.scrollTop += e.deltaY;
      pane.scrollLeft += e.deltaX;
    }
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => window.removeEventListener("wheel", onWheel);
  }, []);
}

function scrollPaneOf(el: Element): Element | null {
  for (let pane = el.parentElement; pane; pane = pane.parentElement) {
    const { overflowY } = getComputedStyle(pane);
    const canScroll = overflowY === "auto" || overflowY === "scroll";
    if (canScroll && pane.scrollHeight > pane.clientHeight) return pane;
  }
  return null;
}
