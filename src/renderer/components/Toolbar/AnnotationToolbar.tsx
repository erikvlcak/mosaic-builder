import { useEffect, useRef, useState } from "react";
import type { SymbolStyle } from "../../model/global-style";
import { useDocumentActive } from "../../tabs/DocumentActiveContext";
import { SymbolGallery } from "./SymbolGallery";

/** "select" stands for no tool: a click selects then. */
export type Tool = "select" | "text" | "symbol" | "scalebar";

interface Props {
  active: Tool;
  onChange: (tool: Tool) => void;
  /** The shape that the Symbol tool places. */
  symbolId: string;
  onSymbolChange: (symbolId: string) => void;
  /** Of the figure, for the shapes in the gallery. */
  symbolStyle: SymbolStyle;
}

export function AnnotationToolbar({
  active,
  onChange,
  symbolId,
  onSymbolChange,
  symbolStyle,
}: Props): JSX.Element {
  const symbolRef = useRef<HTMLButtonElement>(null);
  const [isGalleryWanted, setGalleryWanted] = useState(false);
  // Whatever puts the tool away closes it too: a second click, or Shift+F10.
  const isGalleryOpen = isGalleryWanted && active === "symbol";

  // A press settles the text that is being typed, which can end the tool before
  // the click comes. The click is for the tool that looked pressed. `useOpenFields`
  // listens there too, but only once a text is open, so after this.
  const groupRef = useRef<HTMLDivElement>(null);
  const activeAtPress = useRef<Tool | null>(null);
  const isInFront = useDocumentActive();
  useEffect(() => {
    if (!isInFront) return;
    const onPress = ({ target }: PointerEvent): void => {
      const isHere = groupRef.current?.contains(target as Node) === true;
      activeAtPress.current = isHere ? active : null;
    };
    window.addEventListener("pointerdown", onPress, true);
    return () => window.removeEventListener("pointerdown", onPress, true);
  }, [isInFront, active]);

  function toggle(tool: Tool): void {
    const was = activeAtPress.current ?? active;
    activeAtPress.current = null;
    onChange(was === tool ? "select" : tool);
  }
  const buttonFor = (tool: Tool) => ({
    type: "button" as const,
    className: "btn",
    "aria-pressed": active === tool,
    "data-testid": `anno-tool-${tool}`,
  });
  return (
    <div
      ref={groupRef}
      className="seg"
      role="group"
      aria-label="Add"
      // A key clicks without a press, and the last one can have ended elsewhere.
      onKeyDown={() => {
        activeAtPress.current = null;
      }}
    >
      <button
        {...buttonFor("text")}
        title="Add text — click to place"
        onClick={() => toggle("text")}
      >
        Text
      </button>
      <span className="popover-anchor">
        <button
          {...buttonFor("symbol")}
          ref={symbolRef}
          title="Pick a symbol — click the figure to place"
          aria-haspopup="dialog"
          aria-expanded={isGalleryOpen}
          onClick={() => {
            toggle("symbol");
            setGalleryWanted(true);
          }}
        >
          Symbol ▾
        </button>
        <SymbolGallery
          anchorRef={symbolRef}
          open={isGalleryOpen}
          onClose={() => setGalleryWanted(false)}
          symbolId={symbolId}
          onPick={onSymbolChange}
          symbolStyle={symbolStyle}
        />
      </span>
      <button
        {...buttonFor("scalebar")}
        title="Add scale bar — click a panel"
        onClick={() => toggle("scalebar")}
      >
        Scale bar
      </button>
    </div>
  );
}
