import { closeSync, openSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { bytesOf, readFully, writeFully } from "../export/figure-file";
import { makeWorkingFolder } from "../working-folders";
import { srgbSamples } from "./gray-profile";
import { openedWith, type OpenedImage } from "./open-image";

/** sharp puts the pixels of an uncompressed BigTIFF here, in one run. */
export const PIXELS_AT = 16;
/** Samples converted at once. */
const BLOCK_SAMPLES = 1 << 22;

/**
 * The same picture, as a file of `sharp`'s own at `copyPath` where `sharp`
 * can't read the original's pixels rightly: it takes any channel beyond the
 * colours for transparency, and multiplies the colours by it before it reduces
 * the picture, so taking it away afterwards is too late. And it leaves out the
 * profile of a 16-bit gray picture.
 */
export async function withPlainPixels(
  opened: OpenedImage,
  copyPath: string,
): Promise<OpenedImage> {
  const { image, metadata, otherChannels } = opened;
  const { space, depth, icc } = metadata;
  const samples =
    space === "grey16" && icc !== undefined ? srgbSamples(icc) : undefined;
  if (otherChannels === 0 && samples === undefined) return opened;

  if (otherChannels > 0) image.removeAlpha();
  const isCmyk = space === "cmyk";
  // With its profile the pixels stay as they are, and are converted when the
  // copy is read. CMYK leaves this step as sRGB.
  if (!isCmyk && samples === undefined) image.keepIccProfile();
  const rgb = depth === "ushort" ? "rgb16" : "srgb";
  const { channels } = await image
    .toColourspace(isCmyk ? rgb : space)
    .tiff({ compression: "none", bigtiff: true })
    .toFile(copyPath);
  if (samples !== undefined) {
    convertGray(copyPath, opened.width * opened.height, channels, samples);
  }
  return { ...opened, ...(await openedWith(copyPath, false)) };
}

/** For a reader that has no folder of its own for the copy. */
export async function usingPlainPixels<T>(
  opened: OpenedImage,
  work: (plain: OpenedImage) => Promise<T>,
): Promise<T> {
  const folder = await makeWorkingFolder(tmpdir(), "picture");
  try {
    return await work(await withPlainPixels(opened, path.join(folder, "copy")));
  } finally {
    // Windows holds a file for a moment after its last use.
    await rm(folder, { recursive: true, force: true, maxRetries: 5 }).catch(
      (err: unknown) => console.error("A copy can't be removed:", err),
    );
  }
}

/** `channels` is 2 for a picture with transparency, which stays as it is. */
function convertGray(
  file: string,
  pixels: number,
  channels: number,
  samples: Uint16Array,
): void {
  const fd = openSync(file, "r+");
  try {
    const total = pixels * channels;
    for (let done = 0; done < total; done += BLOCK_SAMPLES) {
      const block = new Uint16Array(Math.min(BLOCK_SAMPLES, total - done));
      const at = PIXELS_AT + done * 2;
      readFully(fd, bytesOf(block), at);
      for (let i = 0; i < block.length; i += channels) {
        block[i] = samples[block[i]!]!;
      }
      writeFully(fd, bytesOf(block), at);
    }
  } finally {
    closeSync(fd);
  }
}
