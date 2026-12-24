import type { OpenedImageDto } from "../../preload/api";
import { basename } from "../basename";
import { newImageId, type ImagePoolItem } from "../model/pool";

const MAX_SENTENCES = 3;

/** The pool holds the original's size, never a working copy's (design D7). */
export function poolItemsFrom(
  files: readonly OpenedImageDto[],
): ImagePoolItem[] {
  return files.map(
    ({ filePath, mime, width, height, bitDepth, calibration }) => ({
      id: newImageId(),
      filename: basename(filePath),
      filePath,
      mime,
      width,
      height,
      bitDepth,
      ...(calibration !== undefined ? { calibration } : {}),
    }),
  );
}

/**
 * What to tell the user about a batch: at most one toast of each kind, because
 * a toast per file would push the first ones out of the tray.
 */
export function importNotices(r: {
  files: readonly OpenedImageDto[];
  refused: readonly string[];
}): { kind: "error" | "info"; message: string }[] {
  const multiPage = pageNotices(r.files);
  const notices: ReturnType<typeof importNotices> = [];
  if (r.refused.length > 0) {
    notices.push({ kind: "error", message: oneMessage(r.refused) });
  }
  if (multiPage.length > 0) {
    notices.push({ kind: "info", message: oneMessage(multiPage) });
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
