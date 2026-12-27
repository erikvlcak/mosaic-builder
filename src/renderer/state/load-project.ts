import type { LoadProjectResult } from "../../preload/api";
import { changeNotes } from "../image/changed-on-disk";
import type { FigureState } from "../model/figure-state";
import { withFile } from "../model/original-file";
import { parentOf } from "../model/paths";
import { keepFramed } from "../model/framing";
import { followImages } from "../model/relocate-anno";
import { fromMosaicFile } from "../model/serialize";

/**
 * The state an opened project resets to, with what main found on disk already
 * in it: a second dispatch would add an undo step and an unsaved mark. `notes`
 * says what is different since the save.
 */
export function projectStateFrom(
  result: Extract<LoadProjectResult, { ok: true }>,
): { state: FigureState; notes: string[] } {
  const { state } = fromMosaicFile(result.file);
  const found = new Map(result.images.map((image) => [image.imageId, image]));
  const pool = state.pool.map((item) => {
    const image = found.get(item.id);
    if (image === undefined) return item;
    const { filePath, mime, header } = image;
    if (header === undefined) return { ...item, filePath, mime };
    return withFile(item, { ...header, filePath, mime });
  });
  const replaced = state.pool.flatMap(({ id, filename }) => {
    const { filePath, insteadOf } = found.get(id) ?? {};
    if (filePath === undefined || insteadOf === undefined) return [];
    return `${filename} is now the file in ${parentOf(filePath)}. The one in ${parentOf(insteadOf)} has another size or date.`;
  });
  return {
    // A file can have another shape by now than when the project was saved.
    state: followImages(state, keepFramed(state, { ...state, pool })),
    notes: [...replaced, ...changeNotes(state.pool, pool)],
  };
}
