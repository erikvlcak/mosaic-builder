import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { isFocusFromKeys } from "../../interaction/key-owner";
import { dropSecondClick, type Spot } from "../../interaction/second-click";
import type { SymbolStyle } from "../../model/global-style";
import { useDocumentActive } from "../../tabs/DocumentActiveContext";
import { controlForKey, firstControl } from "../ContextMenu/menu-keys";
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
    if (shapesRef.current) firstControl(shapesRef.current)?.focus();
  }, [open]);

  // The gallery lies over the figure, where the tool is armed from the first
  // click on.
  const isInFront = useDocumentActive();
  const clickedAt = useRef<Spot | null>(null);
  const [pickedAt, setPickedAt] = useState<Spot | null>(null);
  useEffect(() => {
    if (isInFront && pickedAt !== null) return dropSecondClick(pickedAt);
  }, [isInFront, pickedAt]);

  function pick(id: string): void {
    onPick(id);
    setPickedAt(clickedAt.current);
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
      <div
        ref={shapesRef}
        className="menu-fields"
        onKeyDown={onKeyDown}
        onClickCapture={({ detail, clientX: x, clientY: y }) => {
          // A key clicks too, without a count.
          clickedAt.current = detail > 0 ? { x, y } : null;
        }}
      >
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
