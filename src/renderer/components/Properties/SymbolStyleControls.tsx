import type { StrokeStyle } from "../../model/annotations";
import type { SymbolStyle } from "../../model/global-style";
import { CheckField, HALO_TITLE } from "./inputs/CheckField";
import { ColorField } from "./inputs/ColorField";
import { NumberField } from "./inputs/NumberField";
import { SelectField } from "./inputs/SelectField";

export type SymbolStyleValue = Omit<SymbolStyle, "newSizePx">;

interface Props {
  value: SymbolStyleValue;
  /** Whether the active shape supports filling. False → Filled toggle is disabled. */
  canFill: boolean;
  /**
   * Whether the outline shows on any shape that this is for. By default they
   * are all like the active one, whose filled look has none.
   */
  hasStroke?: boolean;
  onChange: (patch: Partial<SymbolStyleValue>) => void;
  /**
   * After a change that is complete at once. A color and a width are only when
   * their field is left, which is for whoever shows the controls to see.
   */
  onCommit?: () => void;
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
  canFill,
  hasStroke = value.fillMode === "outlined" || !canFill,
  onChange,
  onCommit,
}: Props): JSX.Element {
  const isOutlined = value.fillMode === "outlined" || !canFill;
  const changeAtOnce = (patch: Partial<SymbolStyleValue>): void => {
    onChange(patch);
    onCommit?.();
  };
  return (
    <>
      <div className="field">
        <span className="field-label">Fill</span>
        <div className="seg" role="group" aria-label="Fill">
          <button
            type="button"
            className="btn"
            aria-pressed={!isOutlined}
            disabled={!canFill}
            data-testid="symbol-fill-mode-filled"
            onClick={() => changeAtOnce({ fillMode: "filled" })}
          >
            Filled
          </button>
          <button
            type="button"
            className="btn"
            aria-pressed={isOutlined}
            data-testid="symbol-fill-mode-outlined"
            onClick={() => changeAtOnce({ fillMode: "outlined" })}
          >
            Outlined
          </button>
        </div>
      </div>
      <SelectField
        label="Stroke style"
        data-testid="symbol-stroke-style"
        value={value.strokeStyle}
        options={STROKE_STYLES}
        disabled={!hasStroke}
        onChange={(strokeStyle) => changeAtOnce({ strokeStyle })}
      />
      <NumberField
        label="Stroke width"
        unit="px"
        value={value.strokeWidthPx}
        min={MIN_STROKE_WIDTH}
        max={32}
        disabled={!hasStroke}
        data-testid="symbol-stroke-width"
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
