import type { FillMode, StrokeStyle } from "../../model/annotations";
import { ColorField } from "./inputs/ColorField";
import { NumberField } from "./inputs/NumberField";
import { SelectField } from "./inputs/SelectField";

export interface SymbolStyleValue {
  fillMode: FillMode;
  strokeStyle: StrokeStyle;
  strokeWidthPx: number;
  color: string;
  halo?: boolean;
}

interface Props {
  value: SymbolStyleValue;
  /** Whether the active shape supports filling. False → Filled toggle is disabled. */
  canFill: boolean;
  onChange: (patch: Partial<SymbolStyleValue>) => void;
  /** Optional blur handler for committing transient inputs (color, stroke width). */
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
  onChange,
  onCommit,
}: Props): JSX.Element {
  const isOutlined = value.fillMode === "outlined" || !canFill;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div>
        <div style={{ fontSize: 11, fontWeight: 600, marginBottom: 4 }}>
          Fill
        </div>
        <div className="seg" role="group" aria-label="Fill mode">
          <button
            type="button"
            className="btn"
            aria-pressed={!isOutlined}
            disabled={!canFill}
            data-testid="symbol-fill-mode-filled"
            onClick={() => {
              onChange({ fillMode: "filled" });
              onCommit?.();
            }}
          >
            Filled
          </button>
          <button
            type="button"
            className="btn"
            aria-pressed={isOutlined}
            data-testid="symbol-fill-mode-outlined"
            onClick={() => {
              onChange({ fillMode: "outlined" });
              onCommit?.();
            }}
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
        disabled={!isOutlined}
        onChange={(strokeStyle) => {
          onChange({ strokeStyle });
          onCommit?.();
        }}
      />

      <NumberField
        label="Stroke width (px)"
        value={value.strokeWidthPx}
        min={MIN_STROKE_WIDTH}
        max={32}
        disabled={!isOutlined}
        data-testid="symbol-stroke-width"
        onChange={(strokeWidthPx) => onChange({ strokeWidthPx })}
        {...(onCommit !== undefined ? { onBlur: onCommit } : {})}
      />

      <ColorField
        label="Color"
        value={value.color}
        onChange={(color) => onChange({ color })}
        {...(onCommit !== undefined ? { onBlur: onCommit } : {})}
      />
      <label className="checkbox-row">
        <input
          type="checkbox"
          aria-label="Halo"
          checked={value.halo === true}
          onChange={(e) => {
            onChange({ halo: e.currentTarget.checked });
            onCommit?.();
          }}
        />
        Halo (outline for contrast)
      </label>
    </div>
  );
}
