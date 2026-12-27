import { fileKey } from "./paths";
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
  /** As in `ImageHeader`. */
  realPath?: string;
}

/**
 * The project's files that aren't in the file tree, in the pool's order (file
 * tree, design D16).
 */
export function otherImages(
  pool: readonly ImagePoolItem[],
  isInTree: (path: string, item: ImagePoolItem) => boolean,
): OtherImage[] {
  const found = new Map<string, OtherImage>();
  for (const item of pool) {
    const { id, filePath: path, filename: name, mime } = item;
    const { stamp, realPath } = item;
    if (isInTree(path, item)) continue;
    const key = fileKey(path, realPath);
    const { imageIds, ...file } = found.get(key) ?? {
      path,
      name,
      mime,
      ...(stamp !== undefined ? { stamp } : {}),
      ...(realPath !== undefined ? { realPath } : {}),
      imageIds: [],
    };
    found.set(key, { ...file, imageIds: [...imageIds, id] });
  }
  return [...found.values()];
}
