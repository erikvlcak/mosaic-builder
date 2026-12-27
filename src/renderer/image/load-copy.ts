import type { ImageMime } from "../model/pool";
import type { LoadedCopy } from "./working-copy-store";

/**
 * Asks main for an image's working copy and makes the bitmap the editor draws
 * (large images, design D2). Never rejects: whatever goes wrong marks the
 * image, and the store goes on to the next one.
 */
export async function loadCopy(
  filePath: string,
  mime: ImageMime,
): Promise<LoadedCopy> {
  try {
    const result = await window.api.loadWorkingCopy(filePath, mime);
    if (!result.ok) return { ok: false, reason: result.reason };
    const { width, height, rgba, header } = result.copy;
    // `rgba` can be a window onto a larger buffer, so its offset counts.
    const pixels = new Uint8ClampedArray(
      rgba.buffer,
      rgba.byteOffset,
      rgba.byteLength,
    );
    const bitmap = await createImageBitmap(
      new ImageData(pixels, width, height),
    );
    return { ok: true, bitmap, header };
  } catch {
    return { ok: false, reason: "unreadable" };
  }
}
