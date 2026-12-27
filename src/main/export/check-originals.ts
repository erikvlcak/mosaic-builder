import path from "node:path";
import type { ChangedOriginal, ExportOriginal } from "../../preload/api";
import { sameValue } from "../../renderer/model/same-value";
import type { ProbeImage } from "../images/helper-host";
import { ImageRefusedError } from "../images/refused";

export interface OriginalsCheck {
  /** Ids of images whose file is gone. */
  missing: string[];
  changed: ChangedOriginal[];
}

/**
 * Compares each original with what the editor shows, so that an export never
 * holds data the user has not seen (large images, design D14). Rejects when one
 * can't be compared.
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
    const header = await probe(filePath, mime);
    const sameFile = sameValue(header.stamp, stamp);
    // The layout was made for it, whatever the stamp says.
    const sameSize = header.width === width && header.height === height;
    return sameFile && sameSize ? null : { imageId, header };
  } catch (err) {
    const refusal = err instanceof ImageRefusedError ? err : null;
    if (refusal?.code === "unread") {
      const name = path.basename(filePath);
      throw new Error(`${name} can't be read: ${refusal.reason}. Try again`);
    }
    // Otherwise it is there, but no longer an image that can be read.
    return refusal?.code === "missing" ? imageId : { imageId, header: null };
  }
}
