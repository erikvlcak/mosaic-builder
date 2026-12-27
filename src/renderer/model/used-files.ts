import type { FigureState } from "./figure-state";
import { fileKey, pathKey } from "./paths";
import type { ImagePoolItem } from "./pool";

/** The images, and which of them each panel shows. */
interface ShownImages {
  readonly pool: readonly ImagePoolItem[];
  readonly panels: readonly { readonly imageId?: string | undefined }[];
}

/**
 * How many panels show each file, by its `fileKey`. A file that is shown twice
 * is two images of the pool.
 */
export function usedFiles(state: ShownImages): ReadonlyMap<string, number> {
  const keyOf = new Map(state.pool.map((item) => [item.id, keyOfItem(item)]));
  const used = new Map<string, number>();
  for (const { imageId } of state.panels) {
    const key = imageId === undefined ? undefined : keyOf.get(imageId);
    if (key !== undefined) used.set(key, (used.get(key) ?? 0) + 1);
  }
  return used;
}

/**
 * How many files that a panel shows lie in each folder, however deep, by its
 * `pathKey`. One that is shown through a link counts in the folders on both
 * ways.
 */
export function usedFolders(state: ShownImages): ReadonlyMap<string, number> {
  const shown = new Set(state.panels.map((p) => p.imageId));
  const filesIn = new Map<string, Set<string>>();
  for (const item of state.pool) {
    if (!shown.has(item.id)) continue;
    const { filePath, realPath = filePath } = item;
    for (const folder of [filePath, realPath].flatMap(keysAbove)) {
      const files = filesIn.get(folder) ?? new Set();
      filesIn.set(folder, files.add(keyOfItem(item)));
    }
  }
  return new Map([...filesIn].map(([folder, files]) => [folder, files.size]));
}

function keysAbove(path: string): string[] {
  const key = pathKey(path);
  const keys: string[] = [];
  for (let end = key.length - 1; end >= 0; end--) {
    if (key[end] === "/") keys.push(key.slice(0, end));
  }
  return keys;
}

function keyOfItem({ filePath, realPath }: ImagePoolItem): string {
  return fileKey(filePath, realPath);
}

/** The images of the project that no panel shows. "Other images" lists them. */
export function waitingImages({ pool, panels }: ShownImages): ImagePoolItem[] {
  const placed = new Set(panels.map((p) => p.imageId));
  return pool.filter((item) => !placed.has(item.id));
}

/** A file as the left panel lists it. */
export interface ListedFile {
  path: string;
  /** As in `ImageHeader`. */
  realPath?: string | undefined;
}

/** Every image of the pool with this file. */
export function imagesOf(
  { pool }: Pick<FigureState, "pool">,
  { path, realPath }: ListedFile,
): string[] {
  const key = fileKey(path, realPath);
  return pool.filter((item) => keyOfItem(item) === key).map((item) => item.id);
}

/** The panels that show the file, row by row: the reducer keeps that order. */
export function panelsShowing(
  state: Pick<FigureState, "pool" | "panels">,
  file: ListedFile,
): string[] {
  const imageIds = imagesOf(state, file);
  return state.panels
    .filter((p) => p.imageId !== undefined && imageIds.includes(p.imageId))
    .map((p) => p.id);
}
