import type { OpenedImageDto } from "../../preload/api";
import { basename } from "../basename";
import type { FigureState } from "../model/figure-state";
import { fileFields } from "../model/original-file";
import { fileKey } from "../model/paths";
import { newImageId, type ImagePoolItem } from "../model/pool";
import { typedScaleFor, type TypedScales } from "../model/typed-scales";
import { waitingImages } from "../model/used-files";

const MAX_SENTENCES = 3;

/**
 * New images for the pool, which holds the original's size, never a working
 * copy's (design D7). A scale typed for a file counts for its next image too.
 */
export function poolItemsFrom(
  files: readonly OpenedImageDto[],
  typed: TypedScales,
): ImagePoolItem[] {
  return files.map((file) => {
    const calibration = typedScaleFor(typed, file) ?? file.calibration;
    return {
      id: newImageId(),
      ...fileFields(file),
      ...(calibration !== undefined ? { calibration } : {}),
    };
  });
}

/**
 * The images to place for `files`: those that wait in the pool without a panel,
 * then new ones. A placed image is never moved (file tree, design D14).
 */
export function itemsToPlace(
  files: readonly OpenedImageDto[],
  state: Pick<FigureState, "pool" | "panels">,
  typed: TypedScales,
): ImagePoolItem[] {
  const waiting = waitingImages(state);
  return files.flatMap((file) => {
    const key = fileKey(file.filePath, file.realPath);
    const at = waiting.findIndex(
      (item) => fileKey(item.filePath, item.realPath) === key,
    );
    return at === -1 ? poolItemsFrom([file], typed) : waiting.splice(at, 1);
  });
}

/**
 * What to tell the user about a batch, `infos` first: at most one toast of each
 * kind, because a toast per file would push the first ones out of the tray.
 */
export function importNotices(
  r: {
    files: readonly OpenedImageDto[];
    refused: readonly string[];
  },
  infos: readonly string[] = [],
): { kind: "error" | "info"; message: string }[] {
  const allInfos = [...infos, ...unusedNotices(r.files)];
  const notices: ReturnType<typeof importNotices> = [];
  if (r.refused.length > 0) {
    notices.push({ kind: "error", message: oneMessage(r.refused) });
  }
  if (allInfos.length > 0) {
    notices.push({ kind: "info", message: oneMessage(allInfos) });
  }
  return notices;
}

/** For the files that hold more than the app shows (design D5). */
export function unusedNotices(files: readonly OpenedImageDto[]): string[] {
  return files.flatMap(({ filePath, pages, channels = 1 }) => {
    const more = [
      ...(pages > 1 ? [`${pages} pages`] : []),
      ...(channels > 1 ? [`${channels} channels`] : []),
    ];
    return more.map(
      (what) =>
        `${basename(filePath)} has ${what}. Only the first one is used.`,
    );
  });
}

/**
 * One sentence per line, short enough for a toast. A file in several panels is
 * several images, with the same to say about each.
 */
export function oneMessage(sentences: readonly string[]): string {
  const different = [...new Set(sentences)];
  const lines = different.slice(0, MAX_SENTENCES);
  const more = different.length - lines.length;
  if (more > 0) lines.push(`+${more} more`);
  return lines.join("\n");
}
