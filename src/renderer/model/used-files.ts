import type { FigureState } from "./figure-state";
import { pathKey } from "./paths";
import type { ImagePoolItem } from "./pool";

/** The images, and which of them each panel shows. */
interface ShownImages {
  readonly pool: readonly ImagePoolItem[];
  readonly panels: readonly { readonly imageId?: string | undefined }[];
}

/**
 * How many panels show each file, by its `pathKey`. A file that is shown twice
 * is two images of the pool.
 */
export function usedFiles(state: ShownImages): ReadonlyMap<string, number> {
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

/**
 * How many of the `used` files lie in each folder, however deep. Both go by
 * `pathKey`.
 */
export function usedBelow(
  used: ReadonlyMap<string, number>,
): ReadonlyMap<string, number> {
  const below = new Map<string, number>();
  for (const file of used.keys()) {
    for (let end = file.length - 1; end >= 0; end--) {
      if (file[end] !== "/") continue;
      const folder = file.slice(0, end);
      below.set(folder, (below.get(folder) ?? 0) + 1);
    }
  }
  return below;
}

/** The images of the project that no panel shows. "Other images" lists them. */
export function waitingImages({ pool, panels }: ShownImages): ImagePoolItem[] {
  const placed = new Set(panels.map((p) => p.imageId));
  return pool.filter((item) => !placed.has(item.id));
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
