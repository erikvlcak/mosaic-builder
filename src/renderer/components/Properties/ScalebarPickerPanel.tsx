import type { DefaultScalebarStyle } from "../../model/default-scalebar-style";
import type { Corner } from "../../model/global-style";
import { NumberField } from "./inputs/NumberField";
import { LENGTH_UNITS } from "./ScalebarAnnoForm";
import { SelectField } from "./inputs/SelectField";
import { CornerField } from "./inputs/CornerField";

interface Props {
  value: DefaultScalebarStyle;
  onChange: (next: DefaultScalebarStyle) => void;
  /** Where STYLE puts the bars, as long as none is chosen here. */
  figureCorner: Corner;
  /** Placed images whose image carries a calibration. */
  calibratedCount?: number;
  /** Placed (image-bearing) panels. When both counts are present, a status
   *  line tells the user how many have no scale yet. */
  placedCount?: number;
}

export function ScalebarPickerPanel({
  value,
  onChange,
  figureCorner,
  calibratedCount,
  placedCount,
}: Props): JSX.Element {
  function patch(p: Partial<DefaultScalebarStyle>): void {
    onChange({ ...value, ...p });
  }

  const uncalibrated = (placedCount ?? 0) - (calibratedCount ?? 0);
  const isOne = uncalibrated === 1;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {uncalibrated > 0 && value.lengthUnit !== "px" && (
        <div
          data-testid="scalebar-cal-status"
          style={{
            fontSize: 11,
            color: "var(--c-text-muted)",
            lineHeight: 1.4,
          }}
        >
          {uncalibrated} of {placedCount} image{placedCount === 1 ? "" : "s"}{" "}
          {isOne
            ? "has no scale yet: a click on it asks for one first."
            : "have no scale yet: a click on one asks for it first."}
        </div>
      )}
      <NumberField
        label="Length"
        value={value.lengthValue}
        min={0.001}
        step={1}
        placeholder="Automatic"
        onChange={(lengthValue) => patch({ lengthValue })}
        onClear={() => patch({ lengthValue: null })}
      />
      <SelectField
        label="Unit"
        value={value.lengthUnit}
        options={LENGTH_UNITS}
        onChange={(lengthUnit) => patch({ lengthUnit })}
      />
      <CornerField
        label="Corner (this bar)"
        value={value.cornerOverride ?? figureCorner}
        onChange={(cornerOverride) => patch({ cornerOverride })}
      />
    </div>
  );
}
