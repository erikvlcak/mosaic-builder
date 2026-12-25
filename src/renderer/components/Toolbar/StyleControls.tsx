import { useRef, type Dispatch } from "react";
import type { FigureAction } from "../../model/figure-actions";
import type { FigureState } from "../../model/figure-state";
import type { Corner } from "../../model/global-style";
import type { FieldCommit } from "../../hooks/useFieldCommit";
import { Popover } from "../Popover/Popover";
import { LettersStylePopover } from "./LettersStylePopover";
import { ScalebarStylePopover } from "./ScalebarStylePopover";

export type StylePopoverId = "letters" | "scalebar";

interface Props {
  state: FigureState;
  dispatch: Dispatch<FigureAction>;
  commit: FieldCommit;
  /** Which STYLE popover is open. The parent owns it, so one opens at a time. */
  open: StylePopoverId | null;
  onOpenChange: (next: StylePopoverId | null) => void;
  /** See ScalebarStylePopover's `onCornerAll`. */
  onScalebarCornerAll: (corner: Corner) => void;
}

/**
 * The ribbon's STYLE group (design D4): figure-wide letter and scale-bar
 * style, reachable whatever is selected and whether or not the figure has
 * images, so neither button is ever disabled.
 */
export function StyleControls({
  state,
  dispatch,
  commit,
  open,
  onOpenChange,
  onScalebarCornerAll,
}: Props): JSX.Element {
  const lettersRef = useRef<HTMLButtonElement>(null);
  const scalebarRef = useRef<HTMLButtonElement>(null);
  const close = (): void => onOpenChange(null);
  const toggle = (id: StylePopoverId): void =>
    onOpenChange(open === id ? null : id);

  return (
    <>
      <span className="popover-anchor">
        <button
          ref={lettersRef}
          type="button"
          className="btn"
          aria-haspopup="dialog"
          aria-expanded={open === "letters"}
          data-testid="style-letters-btn"
          title="Figure-wide letter style"
          onClick={() => toggle("letters")}
        >
          Letters ▾
        </button>
        <Popover
          anchorRef={lettersRef}
          open={open === "letters"}
          onClose={close}
          label="Letter style"
        >
          <LettersStylePopover
            state={state}
            dispatch={dispatch}
            commit={commit}
          />
        </Popover>
      </span>
      <span className="popover-anchor">
        <button
          ref={scalebarRef}
          type="button"
          className="btn"
          aria-haspopup="dialog"
          aria-expanded={open === "scalebar"}
          data-testid="style-scalebar-btn"
          title="Figure-wide scale-bar style"
          onClick={() => toggle("scalebar")}
        >
          Scale bar ▾
        </button>
        <Popover
          anchorRef={scalebarRef}
          open={open === "scalebar"}
          onClose={close}
          label="Scale bar style"
        >
          <ScalebarStylePopover
            globalStyle={state.globalStyle}
            dispatch={dispatch}
            commit={commit}
            onCornerAll={onScalebarCornerAll}
          />
        </Popover>
      </span>
    </>
  );
}
