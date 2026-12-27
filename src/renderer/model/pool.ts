import type { FileStamp } from "../../preload/api";

export type ImageMime = "image/png" | "image/jpeg" | "image/tiff";

export interface Calibration {
  unit: "um" | "mm" | "px";
  /**
   * Source pixels per `unit`. For µm: a 6.45 means 6.45 source pixels span 1 µm.
   * Always positive; never zero. The reducer rejects non-finite or non-positive.
   */
  pixelsPerUnit: number;
  source: "tiff-meta" | "manual";
  /** Typed for a file that had another size in pixels. */
  needsCheck?: true;
}

export interface ImagePoolItem {
  id: string;
  filename: string;
  filePath: string;
  mime: ImageMime;
  width: number;
  height: number;
  /** Of the original file. */
  bitDepth: 8 | 16;
  /** Present when extracted from TIFF IFD or saved by the user manually. */
  calibration?: Calibration;
  /** The file's resolution, when it may describe paper. Never in a project. */
  printScale?: Calibration;
  /** The file that the fields above were read from. Never in a project. */
  stamp?: FileStamp;
  /** As in `ImageHeader`. Ask `fileKey` whether two images have one file. */
  realPath?: string;
}

/**
 * Generates a v4 uuid. We use crypto.randomUUID (available in Node 22
 * and modern Chromium); no extra dep needed.
 */
export function newImageId(): string {
  return crypto.randomUUID();
}
