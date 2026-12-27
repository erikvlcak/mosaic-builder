import { useRef } from "react";
import { isWindowSwitch } from "../../hooks/useFieldCommit";
import { useOpenField } from "../../hooks/useOpenFields";
import { isSpinnerStep, NumberInput } from "../Properties/inputs/NumberField";
import { useDraft } from "../Properties/inputs/useDraft";

interface Props {
  rows: number;
  cols: number;
  gutterPx: number;
  gutterColor: string;
  outerGutter: boolean;
  onChangeRows: (rows: number) => void;
  onChangeCols: (cols: number) => void;
  onChangeGutterPx: (px: number) => void;
  onChangeGutterColor: (color: string) => void;
  /** A gutter field lost the focus: its edit is one undo step. */
  onGutterDone?: () => void;
  onChangeOuterGutter: (outerGutter: boolean) => void;
  /**
   * Spec 11: which layout regime is active. The "Reset grid" button only
   * shows when free, since uniform layout already renders equal cells once
   * weights are equal.
   */
  layoutKind?: "uniform" | "free";
  /** Dispatched when the user clicks "Reset grid". */
  onResetUniform?: () => void;
}

export function GridControls({
  rows,
  cols,
  gutterPx,
  gutterColor,
  outerGutter,
  onChangeRows,
  onChangeCols,
  onChangeGutterPx,
  onChangeGutterColor,
  onGutterDone,
  onChangeOuterGutter,
  layoutKind,
  onResetUniform,
}: Props): JSX.Element {
  return (
    <div
      data-testid="grid-controls"
      style={{ display: "flex", gap: 10, alignItems: "center" }}
    >
      {/* "Rows 2 Cols 2" spends ~70px of ribbon on words a "×" says better:
          two number fields flanking a multiplication sign read as a grid
          without labels. The aria-labels carry the naming for screen readers,
          which is where it actually matters. */}
      <span
        style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
        title="Grid size — rows × columns (1–10 each)"
      >
        <TrackCountInput
          label="Rows"
          count={rows}
          onChange={onChangeRows}
          testId="grid-rows-input"
        />
        <span
          aria-hidden="true"
          style={{ fontSize: 11, color: "var(--c-text-faint)" }}
        >
          ×
        </span>
        <TrackCountInput
          label="Columns"
          count={cols}
          onChange={onChangeCols}
          testId="grid-cols-input"
        />
      </span>
      <Field label="Gutter">
        <NumberInput
          label="Gutter (pixels)"
          className="input input-num"
          title="Gutter width in pixels"
          min={0}
          max={40}
          value={gutterPx}
          onChange={onChangeGutterPx}
          onBlur={onGutterDone}
          data-testid="gutter-px-input"
        />
        {/* The swatch is self-evident next to the gutter size; the word
            "Color" was label-for-a-label. */}
        <input
          type="color"
          className="input-color"
          value={gutterColor.length === 7 ? gutterColor : "#FFFFFF"}
          onChange={(e) => onChangeGutterColor(e.target.value.toUpperCase())}
          onBlur={onGutterDone}
          data-testid="gutter-color-input"
          aria-label="Gutter color"
          title="Gutter color"
        />
      </Field>
      <label
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 5,
          fontSize: 11,
          color: "var(--c-text-muted)",
        }}
        title="When off, panels reach the canvas edge and the gutter only appears between them."
      >
        <input
          type="checkbox"
          checked={outerGutter}
          onChange={(e) => onChangeOuterGutter(e.target.checked)}
          data-testid="outer-gutter-toggle"
          aria-label="Outer gutter"
        />
        Outer gutter
      </label>
      {layoutKind === "free" && onResetUniform !== undefined && (
        <button
          type="button"
          className="btn-secondary"
          data-testid="reset-uniform-grid"
          onClick={onResetUniform}
          title="Restore equal-width columns and equal-height rows"
        >
          Reset grid
        </button>
      )}
    </div>
  );
}

/**
 * A typed number waits for Enter or for the field to be left: a smaller grid
 * takes images out of the figure, and 10 begins with a 1.
 */
function TrackCountInput({
  label,
  count,
  onChange,
  testId,
}: {
  label: string;
  count: number;
  onChange: (count: number) => void;
  testId: string;
}): JSX.Element {
  const [typed, setTyped] = useDraft(count);

  function apply(): void {
    setTyped(null);
    if (typed !== null && typed !== "") onChange(Number(typed));
  }

  const input = useRef<HTMLInputElement>(null);
  const takeBack = (): void => setTyped(null);
  useOpenField(
    typed === null
      ? null
      : {
          isUnsaved: typed !== "" && Number(typed) !== count,
          settle: apply,
          undo: takeBack,
          cancel: takeBack,
          owns: (target) => target === input.current,
        },
  );

  return (
    <input
      ref={input}
      type="number"
      className="input input-num"
      min={1}
      max={10}
      value={typed ?? count}
      onChange={(e) => {
        const raw = e.currentTarget.value;
        if (isSpinnerStep(e)) {
          setTyped(null);
          onChange(Number(raw));
        } else {
          setTyped(raw);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") apply();
        else if (e.key === "Escape") takeBack();
      }}
      onBlur={(e) => {
        if (!isWindowSwitch(e.target)) apply();
      }}
      data-testid={testId}
      aria-label={label}
      title={`${label} (1–10)`}
    />
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}): JSX.Element {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
      <span
        style={{
          fontSize: 11,
          color: "var(--c-text-muted)",
          letterSpacing: "0.01em",
        }}
      >
        {label}
      </span>
      {children}
    </span>
  );
}
