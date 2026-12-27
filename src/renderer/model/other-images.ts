import { pathKey } from "./paths";
import type { ImagePoolItem } from "./pool";

/** An image file of the project that the file tree doesn't show. */
export interface OtherImage {
  path: string;
  name: string;
  mime: ImagePoolItem["mime"];
  /** Every image of the pool with this file. */
  imageIds: readonly string[];
  /** The file as the project knows it. */
  stamp?: ImagePoolItem["stamp"];
}

/**
 * The project's files that aren't in the file tree, in the pool's order (file
 * tree, design D16).
 */
export function otherImages(
  pool: readonly ImagePoolItem[],
  isInTree: (path: string) => boolean,
): OtherImage[] {
  const found = new Map<string, OtherImage>();
  for (const { id, filePath: path, filename: name, mime, stamp } of pool) {
    if (isInTree(path)) continue;
    const key = pathKey(path);
    const { imageIds, ...file } = found.get(key) ?? {
      path,
      name,
      mime,
      ...(stamp !== undefined ? { stamp } : {}),
      imageIds: [],
    };
    found.set(key, { ...file, imageIds: [...imageIds, id] });
  }
  return [...found.values()];
}
