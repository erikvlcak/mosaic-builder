import type { ImageHeader, OpenImagesMime } from "../../preload/api";
import { basename } from "../basename";
import type { Calibration, ImagePoolItem } from "./pool";
import { sameValue } from "./same-value";

/** A file on disk, as one reading of it found it. */
export type OriginalFile = Omit<ImageHeader, "pages" | "channels"> & {
  filePath: string;
  mime: OpenImagesMime;
};

/**
 * The image with this file, whichever way it got it: relinked, saved again
 * under its name, or found when a project was opened (scale of a picture,
 * rules 2 and 3). A scale from the file follows the file, a typed one stays.
 * Returns `item` itself when the file is the one it describes.
 */
export function withFile(
  item: ImagePoolItem,
  file: OriginalFile,
): ImagePoolItem {
  const calibration = scaleWith(item, file);
  const next = {
    id: item.id,
    ...fileFields(file),
    ...(calibration !== undefined ? { calibration } : {}),
  };
  return sameValue(next, item) ? item : next;
}

/** What an image has from its file, except for the scale it starts with. */
export function fileFields(
  file: OriginalFile,
): Omit<ImagePoolItem, "id" | "calibration"> {
  const { filePath, mime, width, height, bitDepth } = file;
  const { printScale, stamp, realPath } = file;
  return {
    filename: basename(filePath),
    filePath,
    mime,
    width,
    height,
    bitDepth,
    ...(printScale !== undefined ? { printScale } : {}),
    stamp,
    ...(realPath !== undefined ? { realPath } : {}),
  };
}

function scaleWith(
  item: ImagePoolItem,
  file: OriginalFile,
): Calibration | undefined {
  const { calibration } = item;
  if (calibration?.source !== "manual") return file.calibration;
  // A cropped copy still has the scale and a shrunken one doesn't, and nothing
  // in the file says which of them it is.
  return isResized(item, file)
    ? { ...calibration, needsCheck: true }
    : calibration;
}

/** What there is to say when `before` became `after`, in finished sentences. */
export function whatChanged(
  before: ImagePoolItem,
  after: ImagePoolItem,
): string[] {
  const sentences: string[] = [];
  if (isResized(before, after)) {
    const check =
      after.calibration?.source === "manual"
        ? "check the crop and the scale you typed"
        : "check the crop";
    sentences.push(`Its size in pixels is different, so ${check}.`);
  }
  if (before.calibration?.source === "tiff-meta") {
    if (after.calibration === undefined) {
      sentences.push(
        "It has no scale any more, so its scale bars are not shown.",
      );
    } else if (!sameValue(before.calibration, after.calibration)) {
      sentences.push("Its scale changed with it.");
    }
  }
  return sentences;
}

type Size = Pick<ImagePoolItem, "width" | "height">;

function isResized(a: Size, b: Size): boolean {
  return a.width !== b.width || a.height !== b.height;
}
