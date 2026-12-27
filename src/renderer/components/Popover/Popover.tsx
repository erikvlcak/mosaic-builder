import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { useEscape } from "../../hooks/useEscape";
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
 * The outside pointerdown is listened for in the capture phase (annotation handles stop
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

  useEscape(open, onClose);

  useEffect(() => {
    if (!open || !documentActive) return;
    function onPointerDown(e: PointerEvent): void {
      const t = e.target;
      if (!(t instanceof Node)) return;
      if (panelRef.current?.contains(t) === true) return;
      if (anchorRef.current?.contains(t) === true) return;
      onCloseRef.current();
    }
    document.addEventListener("pointerdown", onPointerDown, true);
    return () =>
      document.removeEventListener("pointerdown", onPointerDown, true);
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
