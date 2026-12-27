import { fileKey } from "./paths";
import type { Calibration, ImagePoolItem } from "./pool";

/**
 * The scales typed in a tab, by `fileKey`, also of files that have left the
 * project (scale of a picture, rule 5).
 */
export type TypedScales = ReadonlyMap<
  string,
  Pick<ImagePoolItem, "width" | "height"> & { calibration: Calibration }
>;

export const NO_TYPED_SCALES: TypedScales = new Map();

/** `known` with those of the pool, or `known` itself when it has them all. */
export function rememberScales(
  known: TypedScales,
  pool: readonly ImagePoolItem[],
): TypedScales {
  const next = new Map(known);
  const typed = new Set<string>();
  for (const { filePath, realPath, width, height, calibration } of pool) {
    // One that is yet to be checked isn't known to be this file's.
    if (calibration?.source !== "manual" || calibration.needsCheck) continue;
    const key = fileKey(filePath, realPath);
    typed.add(key);
    next.set(key, { width, height, calibration });
  }
  for (const { filePath, realPath } of pool) {
    const key = fileKey(filePath, realPath);
    // It is there without one: the user took it back, or the file changed.
    if (!typed.has(key)) next.delete(key);
  }
  return isSame(known, next) ? known : next;
}

function isSame(a: TypedScales, b: TypedScales): boolean {
  return (
    a.size === b.size &&
    [...b].every(([key, { width, height, calibration }]) => {
      const old = a.get(key);
      return (
        old?.calibration === calibration &&
        old.width === width &&
        old.height === height
      );
    })
  );
}

/**
 * None for a file that has another size by now: a new image has no scale bar
 * yet, so asking again costs less than a wrong one.
 */
export function typedScaleFor(
  scales: TypedScales,
  file: Pick<ImagePoolItem, "filePath" | "realPath" | "width" | "height">,
): Calibration | undefined {
  const typed = scales.get(fileKey(file.filePath, file.realPath));
  return typed?.width === file.width && typed.height === file.height
    ? typed.calibration
    : undefined;
}
