import { STROKE_WIDTH_LIMITS } from "../../model/annotations";
import type { SymbolStyle } from "../../model/global-style";
import { CheckField, HALO_TITLE } from "./inputs/CheckField";
import { ColorField } from "./inputs/ColorField";
import { NumberField } from "./inputs/NumberField";
import { SelectField } from "./inputs/SelectField";
import { FILL_MODES, STROKE_STYLES } from "./inputs/symbol-options";

export type SymbolStyleValue = Omit<SymbolStyle, "newSizePx">;

interface Props {
  value: SymbolStyleValue;
  onChange: (patch: Partial<SymbolStyleValue>) => void;
  /**
   * Before and after a change that is complete at once, so that an edit still
   * open doesn't join its undo step. A color and a width are complete only when
   * their field is left, which is for whoever shows the controls to see.
   */
  onCommit: () => void;
}

export function SymbolStyleControls({
  value,
  onChange,
  onCommit,
}: Props): JSX.Element {
  const changeAtOnce = (patch: Partial<SymbolStyleValue>): void => {
    onCommit();
    onChange(patch);
    onCommit();
  };
  return (
    <>
      <div className="field">
        <span className="field-label">Fill</span>
        <div className="seg" role="group" aria-label="Fill">
          {FILL_MODES.map(({ value: fillMode, label }) => (
            <button
              key={fillMode}
              type="button"
              className="btn"
              aria-pressed={value.fillMode === fillMode}
              onClick={() => changeAtOnce({ fillMode })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <SelectField
        label="Stroke style"
        value={value.strokeStyle}
        options={STROKE_STYLES}
        onChange={(strokeStyle) => changeAtOnce({ strokeStyle })}
      />
      <NumberField
        label="Stroke width"
        unit="px"
        value={value.strokeWidthPx}
        {...STROKE_WIDTH_LIMITS}
        onChange={(strokeWidthPx) => onChange({ strokeWidthPx })}
      />
      <ColorField
        label="Color"
        value={value.color}
        onChange={(color) => onChange({ color })}
      />
      <CheckField
        label="Halo"
        title={HALO_TITLE}
        checked={value.halo}
        onChange={(halo) => changeAtOnce({ halo })}
      />
    </>
  );
}
