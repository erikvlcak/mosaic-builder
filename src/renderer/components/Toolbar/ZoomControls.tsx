import { useRef } from "react";
import { isWindowSwitch } from "../../hooks/useFieldCommit";
import { useOpenField } from "../../hooks/useOpenFields";
import { GLYPHS } from "../../platform/shortcuts";
import { useDraft } from "../Properties/inputs/useDraft";

export interface ZoomControlsProps {
  /** Zoom shown to the user, e.g. 100 for 100%. */
  displayPct: number;
  /** True when the view is in fit-to-window mode. */
  isFit: boolean;
  onFit: () => void;
  onActualSize: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onSetPercent: (pct: number) => void;
}

export function ZoomControls({
  displayPct,
  isFit,
  onFit,
  onActualSize,
  onZoomIn,
  onZoomOut,
  onSetPercent,
}: ZoomControlsProps): JSX.Element {
  const { mod, plus, minus, chord } = GLYPHS;
  const [typed, setTyped] = useDraft(displayPct);

  function apply(): void {
    setTyped(null);
    const n = Number.parseInt(typed ?? "", 10);
    if (Number.isFinite(n) && n > 0) onSetPercent(n);
  }

  const input = useRef<HTMLInputElement>(null);
  const takeBack = (): void => setTyped(null);
  useOpenField(
    typed === null
      ? null
      : {
          isUnsaved: false,
          settle: (how) => {
            // The zoom is in no file.
            if (how === "leave") apply();
          },
          undo: takeBack,
          cancel: takeBack,
          owns: (target) => target === input.current,
        },
  );

  return (
    <div className="zoom-controls" data-testid="zoom-controls">
      <button
        type="button"
        className={`btn${isFit ? " btn-active" : ""}`}
        data-testid="zoom-fit"
        onClick={onFit}
        title={`Fit to window (${chord(mod, "0")})`}
      >
        Fit
      </button>
      <button
        type="button"
        className="btn"
        data-testid="zoom-actual"
        onClick={onActualSize}
        title={`Actual pixels — 100% (${chord(mod, "1")})`}
      >
        100%
      </button>
      <button
        type="button"
        className="btn btn-icon"
        data-testid="zoom-out"
        onClick={onZoomOut}
        title={`Zoom out (${chord(mod, minus)})`}
        aria-label="Zoom out"
      >
        −
      </button>
      <input
        ref={input}
        type="text"
        inputMode="numeric"
        className="input input-num"
        data-testid="zoom-pct-input"
        value={typed ?? displayPct}
        onChange={(e) => setTyped(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") apply();
          else if (e.key === "Escape") takeBack();
        }}
        onBlur={(e) => {
          if (!isWindowSwitch(e.target)) apply();
        }}
        aria-label="Zoom percent"
      />
      <button
        type="button"
        className="btn btn-icon"
        data-testid="zoom-in"
        onClick={onZoomIn}
        title={`Zoom in (${chord(mod, plus)})`}
        aria-label="Zoom in"
      >
        +
      </button>
    </div>
  );
}
