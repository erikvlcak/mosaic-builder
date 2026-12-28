import type { BarLength } from "../../model/annotations";
import { canMeasure } from "../../model/figure-actions";
import type { ImagePoolItem } from "../../model/pool";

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
