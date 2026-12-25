import type { FigureState } from "./figure-state";
import { pathKey } from "./paths";

/**
 * How many panels show each file, by its `pathKey`. A file that is shown twice
 * is two images of the pool.
 */
export function usedFiles(
  state: Pick<FigureState, "pool" | "panels">,
): ReadonlyMap<string, number> {
  const keyOf = new Map(
    state.pool.map((item) => [item.id, pathKey(item.filePath)]),
  );
  const used = new Map<string, number>();
  for (const { imageId } of state.panels) {
    const key = imageId === undefined ? undefined : keyOf.get(imageId);
    if (key !== undefined) used.set(key, (used.get(key) ?? 0) + 1);
  }
  return used;
}
