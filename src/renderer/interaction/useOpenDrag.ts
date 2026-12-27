import { useCallback, useEffect, useRef } from "react";

/**
 * For Undo while the mouse button is down. Every drag computes from where it
 * began, so it has to end, or its next move brings the change back. Returns
 * whether there was one.
 */
export function useOpenDrag(
  isEnabled: boolean,
  revert: (this: void) => void,
): () => boolean {
  const press = useRef<{ target: EventTarget; pointerId: number } | null>(null);

  useEffect(() => {
    if (!isEnabled) return;
    function onDown(e: PointerEvent): void {
      if (e.button !== 0 || e.target === null) return;
      press.current = { target: e.target, pointerId: e.pointerId };
    }
    function onEnd(): void {
      press.current = null;
    }
    const ends = ["pointerup", "pointercancel"] as const;
    window.addEventListener("pointerdown", onDown, true);
    for (const end of ends) window.addEventListener(end, onEnd, true);
    // Not in the capture phase, where it is also the blur of the field that
    // this press leaves.
    window.addEventListener("blur", onEnd);
    return () => {
      onEnd();
      window.removeEventListener("pointerdown", onDown, true);
      for (const end of ends) window.removeEventListener(end, onEnd, true);
      window.removeEventListener("blur", onEnd);
    };
  }, [isEnabled]);

  return useCallback(() => {
    if (press.current === null) return false;
    const { target, pointerId } = press.current;
    // First, because a drag that ends commits what it has done.
    revert();
    // What the system sends when it takes the pointer away, so each drag knows
    // it. One whose element is gone listens on `window`, if at all.
    const isThere = target instanceof Node && target.isConnected;
    (isThere ? target : window).dispatchEvent(
      new PointerEvent("pointercancel", { bubbles: true, pointerId }),
    );
    return true;
  }, [revert]);
}
