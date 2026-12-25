import type { OpenedImageDto } from "../../preload/api";
import { basename } from "../basename";
import type { FigureState } from "../model/figure-state";
import { pathKey } from "../model/paths";
import { newImageId, type ImagePoolItem } from "../model/pool";

const MAX_SENTENCES = 3;

/**
 * New images for the pool, which holds the original's size, never a working
 * copy's (design D7). A scale typed for a file counts for its next copy too
 * (file tree, design D14).
 */
export function poolItemsFrom(
  files: readonly OpenedImageDto[],
  pool: readonly ImagePoolItem[],
): ImagePoolItem[] {
  return files.map(({ filePath, mime, width, height, bitDepth, ...file }) => {
    const calibration = typedScale(filePath, pool) ?? file.calibration;
    return {
      id: newImageId(),
      filename: basename(filePath),
      filePath,
      mime,
      width,
      height,
      bitDepth,
      ...(calibration !== undefined ? { calibration } : {}),
    };
  });
}

function typedScale(
  filePath: string,
  pool: readonly ImagePoolItem[],
): ImagePoolItem["calibration"] {
  const typed = pool.filter(
    (item) =>
      item.calibration?.source === "manual" &&
      pathKey(item.filePath) === pathKey(filePath),
  );
  return typed.at(-1)?.calibration;
}

/**
 * The images to place for `files`: those that wait in the pool without a panel,
 * then new ones. A placed image is never moved (file tree, design D14).
 */
export function itemsToPlace(
  files: readonly OpenedImageDto[],
  state: Pick<FigureState, "pool" | "panels">,
): ImagePoolItem[] {
  const waiting = waitingImages(state);
  return files.flatMap((file) => {
    const at = waiting.findIndex(
      (item) => pathKey(item.filePath) === pathKey(file.filePath),
    );
    return at === -1
      ? poolItemsFrom([file], state.pool)
      : waiting.splice(at, 1);
  });
}

/** The images of the project that no panel shows. "Other images" lists them. */
export function waitingImages(
  state: Pick<FigureState, "pool" | "panels">,
): ImagePoolItem[] {
  const placed = new Set(state.panels.map((p) => p.imageId));
  return state.pool.filter((item) => !placed.has(item.id));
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
  const allInfos = [...infos, ...pageNotices(r.files)];
  const notices: ReturnType<typeof importNotices> = [];
  if (r.refused.length > 0) {
    notices.push({ kind: "error", message: oneMessage(r.refused) });
  }
  if (allInfos.length > 0) {
    notices.push({ kind: "info", message: oneMessage(allInfos) });
  }
  return notices;
}

/** A sentence for each file that has more pages than the app uses (design D5). */
export function pageNotices(files: readonly OpenedImageDto[]): string[] {
  return files
    .filter((f) => f.pages > 1)
    .map(
      (f) =>
        `${basename(f.filePath)} has ${f.pages} pages. Only the first one is used.`,
    );
}

/** One sentence per line, short enough for a toast. */
export function oneMessage(sentences: readonly string[]): string {
  const lines = sentences.slice(0, MAX_SENTENCES);
  const more = sentences.length - lines.length;
  if (more > 0) lines.push(`+${more} more`);
  return lines.join("\n");
}
