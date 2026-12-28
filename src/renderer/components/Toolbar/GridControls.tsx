import { useRef } from "react";
import { isWindowSwitch } from "../../hooks/useFieldCommit";
import { useOpenField } from "../../hooks/useOpenFields";
import { isSpinnerStep } from "../Properties/inputs/NumberField";
import { useDraft } from "../Properties/inputs/useDraft";

interface Props {
  rows: number;
  cols: number;
  onChangeRows: (rows: number) => void;
  onChangeCols: (cols: number) => void;
}

export function GridControls({
  rows,
  cols,
  onChangeRows,
  onChangeCols,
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
