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

/** Every image of the pool with this file. */
export function imagesOf(
  { pool }: Pick<FigureState, "pool">,
  path: string,
): string[] {
  const key = pathKey(path);
  return pool
    .filter((item) => pathKey(item.filePath) === key)
    .map((item) => item.id);
}

/** The panels that show the file, row by row: the reducer keeps that order. */
export function panelsShowing(
  state: Pick<FigureState, "pool" | "panels">,
  path: string,
): string[] {
  const imageIds = imagesOf(state, path);
  return state.panels
    .filter((p) => p.imageId !== undefined && imageIds.includes(p.imageId))
    .map((p) => p.id);
}
