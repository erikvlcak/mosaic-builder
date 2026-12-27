import type { Dispatch } from "react";
import type { BarLength, ScaleBarAnnotation } from "../../model/annotations";
import type { FigureAction } from "../../model/figure-actions";
import {
  canMeasure,
  removeAnnotation,
  updateAnnotation,
} from "../../model/figure-actions";
import type { ImagePoolItem } from "../../model/pool";
import type { Corner } from "../../model/global-style";
import type { FieldCommit } from "../../hooks/useFieldCommit";
import { withUnit } from "../../render/scalebar";
import { NumberField } from "./inputs/NumberField";
import { SelectField } from "./inputs/SelectField";
import { CornerField } from "./inputs/CornerField";

export const LENGTH_UNITS = [
  { value: "um", label: "µm" },
  { value: "mm", label: "mm" },
  { value: "px", label: "px" },
] as const;

export type LengthUnits = readonly (typeof LENGTH_UNITS)[number][];

/**
 * The units to choose from. Without a scale, only the pixels of the image can
 * be counted. The unit a bar has already is always there, or the list would
 * show another one: the panel can get an image without a scale later.
 */
export const unitsFor = (
  image: ImagePoolItem | undefined,
  current?: BarLength["lengthUnit"],
): LengthUnits =>
  LENGTH_UNITS.filter(
    ({ value }) =>
      image === undefined || value === current || canMeasure(image, value),
  );

interface Props {
  anno: ScaleBarAnnotation;
  /** The image that the bar measures. */
  image?: ImagePoolItem | undefined;
  dispatch: Dispatch<FigureAction>;
  commit: FieldCommit;
}

export function ScalebarAnnoForm({
  anno,
  image,
  dispatch,
  commit,
}: Props): JSX.Element {
  function patch(p: Partial<ScaleBarAnnotation>, immediate = false): void {
    dispatch(updateAnnotation(anno.id, p));
    commit.markDirty();
    if (immediate) commit.flush();
  }
  const corner: Corner = anno.cornerOverride ?? "br";
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <NumberField
        label="Length"
        value={anno.lengthValue}
        min={0.001}
        step={1}
        onChange={(lengthValue) => patch({ lengthValue })}
        onBlur={commit.flush}
      />
      <SelectField
        label="Unit"
        value={anno.lengthUnit}
        options={unitsFor(image, anno.lengthUnit)}
        onChange={(lengthUnit) => patch(withUnit(anno, lengthUnit), true)}
      />
      <CornerField
        label="Corner"
        value={corner}
        onChange={(c) => patch({ cornerOverride: c }, true)}
      />
      <button
        type="button"
        className="btn btn-danger"
        onClick={() => {
          dispatch(removeAnnotation(anno.id));
          commit.flush();
        }}
        style={{ marginTop: 4 }}
      >
        Delete annotation
      </button>
    </div>
  );
}
