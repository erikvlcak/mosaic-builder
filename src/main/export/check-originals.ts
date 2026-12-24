import type {
  ChangedOriginal,
  ExportOriginal,
  FileStamp,
  ImageHeader,
} from "../../preload/api";
import { fileStamp } from "../file-stamp";
import { ImageRefusedError } from "../images/refused";
import type { ImageMime } from "../mime";

export interface OriginalsCheck {
  /** Ids of images whose file is gone. */
  missing: string[];
  changed: ChangedOriginal[];
}

/**
 * Compares each original with what the editor shows, so that an export never
 * holds data the user has not seen (large images, design D14).
 */
export async function checkOriginals(
  originals: readonly ExportOriginal[],
  probe: (filePath: string, mime: ImageMime) => Promise<ImageHeader>,
): Promise<OriginalsCheck> {
  const result: OriginalsCheck = { missing: [], changed: [] };
  for (const { imageId, filePath, mime, width, height, stamp } of originals) {
    try {
      const sameFile = isSame(await fileStamp(filePath), stamp);
      const header = await probe(filePath, mime);
      // Undo can bring back the size that a replaced file had before.
      const sameSize = header.width === width && header.height === height;
      if (sameFile && sameSize) continue;
      result.changed.push({ imageId, header });
    } catch (err) {
      if (isMissing(err)) result.missing.push(imageId);
      // It is there, but no longer an image that can be read.
      else result.changed.push({ imageId, header: null });
    }
  }
  return result;
}

function isSame(a: FileStamp, b: FileStamp): boolean {
  return a.bytes === b.bytes && a.mtimeMs === b.mtimeMs;
}

function isMissing(err: unknown): boolean {
  return err instanceof ImageRefusedError
    ? err.code === "missing"
    : (err as NodeJS.ErrnoException).code === "ENOENT";
}
