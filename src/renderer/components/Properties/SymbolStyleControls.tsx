import type { StrokeStyle } from "../../model/annotations";
import type { SymbolStyle } from "../../model/global-style";
import { CheckField, HALO_TITLE } from "./inputs/CheckField";
import { ColorField } from "./inputs/ColorField";
import { NumberField } from "./inputs/NumberField";
import { SelectField } from "./inputs/SelectField";

export type SymbolStyleValue = Omit<SymbolStyle, "newSizePx">;

interface Props {
  value: SymbolStyleValue;
  onChange: (patch: Partial<SymbolStyleValue>) => void;
  /**
   * After a change that is complete at once. A color and a width are only when
   * their field is left, which is for whoever shows the controls to see.
   */
  onCommit: () => void;
}

/** An outline of 0 would leave nothing of the symbol to see or to click. */
const MIN_STROKE_WIDTH = 0.5;

const STROKE_STYLES: { value: StrokeStyle; label: string }[] = [
  { value: "solid", label: "Solid" },
  { value: "dashed", label: "Dashed" },
  { value: "dotted", label: "Dotted" },
];

export function SymbolStyleControls({
  value,
  onChange,
  onCommit,
}: Props): JSX.Element {
  const changeAtOnce = (patch: Partial<SymbolStyleValue>): void => {
    onChange(patch);
    onCommit();
  };
  return (
    <>
      <div className="field">
        <span className="field-label">Fill</span>
        <div className="seg" role="group" aria-label="Fill">
          <button
            type="button"
            className="btn"
            aria-pressed={value.fillMode === "filled"}
            onClick={() => changeAtOnce({ fillMode: "filled" })}
          >
            Filled
          </button>
          <button
            type="button"
            className="btn"
            aria-pressed={value.fillMode === "outlined"}
            onClick={() => changeAtOnce({ fillMode: "outlined" })}
          >
            Outlined
          </button>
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
        min={MIN_STROKE_WIDTH}
        max={32}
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
