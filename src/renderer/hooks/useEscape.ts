import { useEffect, useRef } from "react";
import { useDocumentActive } from "../tabs/DocumentActiveContext";

/**
 * Esc for what lies over the figure: a window, a popover, a menu. One press
 * closes one thing, so nobody below hears of it. That takes the first place in
 * the order of listeners, `window` in the capture phase: Frame mode listens on
 * `document`, the shortcuts in the bubble phase.
 */
export function useEscape(isOpen: boolean, onEscape: () => void): void {
  const latest = useRef(onEscape);
  latest.current = onEscape;
  const isListening = useDocumentActive() && isOpen;

  useEffect(() => {
    if (!isListening) return;
    function onKeyDown(e: KeyboardEvent): void {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      latest.current();
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [isListening]);
}
