import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { useDocumentActive } from "../../tabs/DocumentActiveContext";

interface Props {
  /**
   * The button that toggles the popover. A pointerdown on it doesn't count
   * as an outside click, so the button's own onClick can close the popover
   * instead of it closing on pointerdown and reopening on click.
   */
  anchorRef: RefObject<HTMLElement>;
  open: boolean;
  onClose: () => void;
  /** Accessible name of the dialog. */
  label: string;
  children: ReactNode;
}

/**
 * Non-modal panel under its anchor button (STYLE popovers, design D7/D8).
 * The caller wraps anchor and popover in one `position: relative` element.
 *
 * Esc is caught on `window` in the capture phase and stopped there, so the
 * same press never reaches useKeyboardShortcuts' bubble-phase listener,
 * whose resolveEscape would also clear the selection. The outside
 * pointerdown is listened for in the capture phase (annotation handles stop
 * propagation) and never prevented, so the canvas still gets it.
 */
export function Popover({
  anchorRef,
  open,
  onClose,
  label,
  children,
}: Props): JSX.Element | null {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const documentActive = useDocumentActive();

  useEffect(() => {
    if (!open || !documentActive) return;
    function onPointerDown(e: PointerEvent): void {
      const t = e.target;
      if (!(t instanceof Node)) return;
      if (panelRef.current?.contains(t) === true) return;
      if (anchorRef.current?.contains(t) === true) return;
      onCloseRef.current();
    }
    function onKeyDown(e: KeyboardEvent): void {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onCloseRef.current();
    }
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, documentActive, anchorRef]);

  if (!open) return null;
  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={label}
      className="menu popover"
    >
      {children}
    </div>
  );
}
