import type { LoadProjectResult } from "../../preload/api";
import type { FigureState } from "../model/figure-state";
import { fromMosaicFile } from "../model/serialize";

/**
 * The state an opened project resets to, with what main found on disk already
 * in it: a second dispatch would add an undo step and an unsaved mark.
 */
export function projectStateFrom(
  result: Extract<LoadProjectResult, { ok: true }>,
): { state: FigureState; changedSize: string[] } {
  const { state } = fromMosaicFile(result.file);
  const found = new Map(result.images.map((image) => [image.imageId, image]));
  const changedSize: string[] = [];
  const pool = state.pool.map((item) => {
    const image = found.get(item.id);
    if (image === undefined) return item;
    const { filePath, mime, header } = image;
    if (header === undefined) return { ...item, filePath, mime };
    // The header's calibration is left out, as in a relink: the saved one may
    // be the user's own.
    const { width, height, bitDepth } = header;
    if (width !== item.width || height !== item.height) {
      changedSize.push(item.filename);
    }
    return { ...item, filePath, mime, width, height, bitDepth };
  });
  return { state: { ...state, pool }, changedSize };
}
