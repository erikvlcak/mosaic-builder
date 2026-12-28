import { useEffect, useRef, type KeyboardEvent, type RefObject } from "react";
import { isFocusFromKeys } from "../../interaction/key-owner";
import type { SymbolStyle } from "../../model/global-style";
import { controlForKey } from "../ContextMenu/menu-keys";
import { Popover } from "../Popover/Popover";
import { SymbolGrid } from "../Properties/SymbolGrid";

interface Props {
  /** The Symbol button. */
  anchorRef: RefObject<HTMLButtonElement>;
  open: boolean;
  onClose: () => void;
  symbolId: string;
  onPick: (symbolId: string) => void;
  symbolStyle: SymbolStyle;
}

/** The shapes of the Symbol tool, without any setting (one place for settings, design D16). */
export function SymbolGallery({
  anchorRef,
  open,
  onClose,
  symbolId,
  onPick,
  symbolStyle,
}: Props): JSX.Element {
  const shapesRef = useRef<HTMLDivElement>(null);

  // After a click the user goes on with the figure, and not with the gallery.
  useEffect(() => {
    if (!open || !isFocusFromKeys()) return;
    shapesRef.current
      ?.querySelector<HTMLElement>('[aria-pressed="true"]')
      ?.focus();
  }, [open]);

  function pick(id: string): void {
    onPick(id);
    anchorRef.current?.focus();
    onClose();
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>): void {
    // Tab goes on as in the page, and closes the gallery once it leaves it.
    if (e.key === "Tab") return;
    const next = controlForKey(e.currentTarget, e);
    if (next === null) return;
    // Otherwise an arrow key also moves the selected labels.
    e.preventDefault();
    e.stopPropagation();
    next.focus();
  }

  return (
    <Popover
      anchorRef={anchorRef}
      open={open}
      onClose={onClose}
      label="Choose a symbol"
    >
      <div ref={shapesRef} className="menu-fields" onKeyDown={onKeyDown}>
        <SymbolGrid
          value={symbolId}
          currentColor={symbolStyle.color}
          currentStrokeWidthPx={symbolStyle.strokeWidthPx}
          currentFillMode={symbolStyle.fillMode}
          currentStrokeStyle={symbolStyle.strokeStyle}
          onChange={pick}
        />
      </div>
    </Popover>
  );
}
