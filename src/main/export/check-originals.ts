import type {
  ChangedOriginal,
  ExportOriginal,
  FileStamp,
} from "../../preload/api";
import { fileStamp } from "../file-stamp";
import type { ProbeImage } from "../images/helper-host";
import { ImageRefusedError } from "../images/refused";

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
  probe: ProbeImage,
): Promise<OriginalsCheck> {
  // All at once, as for an import: one by one, a working copy could get into
  // the helper's queue before each header.
  const outcomes = await Promise.all(
    originals.map((original) => checkOriginal(original, probe)),
  );
  const result: OriginalsCheck = { missing: [], changed: [] };
  for (const outcome of outcomes) {
    if (typeof outcome === "string") result.missing.push(outcome);
    else if (outcome !== null) result.changed.push(outcome);
  }
  return result;
}

/** Null when nothing changed, and the image's id when its file is gone. */
async function checkOriginal(
  { imageId, filePath, mime, width, height, stamp }: ExportOriginal,
  probe: ProbeImage,
): Promise<ChangedOriginal | string | null> {
  try {
    const sameFile = isSame(await fileStamp(filePath), stamp);
    const header = await probe(filePath, mime);
    // Undo can bring back the size that a replaced file had before.
    const sameSize = header.width === width && header.height === height;
    return sameFile && sameSize ? null : { imageId, header };
  } catch (err) {
    // Otherwise it is there, but no longer an image that can be read.
    return isMissing(err) ? imageId : { imageId, header: null };
  }
}

function isSame(a: FileStamp, b: FileStamp): boolean {
  return a.bytes === b.bytes && a.mtimeMs === b.mtimeMs;
}

function isMissing(err: unknown): boolean {
  return err instanceof ImageRefusedError
    ? err.code === "missing"
    : (err as NodeJS.ErrnoException).code === "ENOENT";
}
