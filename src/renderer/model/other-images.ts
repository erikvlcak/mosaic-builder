import type { FigureState } from "./figure-state";
import { isInFolders, pathKey } from "./paths";
import type { ImagePoolItem } from "./pool";
import { usedFiles } from "./used-files";

/** An image file of the project that the file tree doesn't show. */
export interface OtherImage {
  path: string;
  name: string;
  mime: ImagePoolItem["mime"];
  /** Every image of the pool with this file. */
  imageIds: readonly string[];
  /** How many panels show it. */
  placed: number;
}

/**
 * The project's files outside the open folders, in the pool's order (file tree,
 * design D16).
 */
export function otherImages(
  state: Pick<FigureState, "pool" | "panels">,
  openFolders: readonly string[],
): OtherImage[] {
  const used = usedFiles(state);
  const found = new Map<string, OtherImage>();
  for (const { id, filePath: path, filename: name, mime } of state.pool) {
    if (isInFolders(openFolders, path)) continue;
    const key = pathKey(path);
    const { imageIds, ...file } = found.get(key) ?? {
      path,
      name,
      mime,
      imageIds: [],
      placed: used.get(key) ?? 0,
    };
    found.set(key, { ...file, imageIds: [...imageIds, id] });
  }
  return [...found.values()];
}
