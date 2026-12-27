import { open, stat } from "node:fs/promises";
import sharp, { type Metadata, type Sharp } from "sharp";
import {
  gigabytesRoundedUp,
  MAX_FILE_BYTES,
} from "../../renderer/model/file-size";
import type { ImageMime } from "../mime";
import { ImageRefusedError } from "./refused";
import { readTiffTags, type TiffTags } from "./tiff-tags";

// libvips can keep opened files by name, and then a file replaced on disk comes
// back as its old picture. It does so only for reads out of sequence, which
// these are not; switched off so that no later option can bring it back.
sharp.cache(false);

/**
 * The compression schemes sharp's build decodes. It reads the header of a file
 * with any other scheme too and fails only on the pixels, which is too late to
 * refuse the import.
 */
const SUPPORTED_COMPRESSIONS = new Set([
  1, 2, 3, 4, 5, 7, 8, 32766, 32771, 32773, 32809, 32946, 34676, 34677, 50001,
]);

/** Unsupported schemes a user may know by name. Four numbers mean JPEG 2000. */
const COMPRESSION_NAMES = new Map([
  [33003, "JPEG 2000"],
  [33004, "JPEG 2000"],
  [33005, "JPEG 2000"],
  [34712, "JPEG 2000"],
  [34925, "LZMA"],
  [50000, "Zstandard"],
]);

/** What a TIFF says its colours are. */
const CMYK = 5;
const CIELAB = 8;

export interface OpenedImage {
  image: Sharp;
  metadata: Metadata;
  /** The size it is decoded to, after a JPEG's or PNG's rotation tag. */
  width: number;
  height: number;
  /** Only a TIFF has them. */
  tags: TiffTags | undefined;
  /** Channels beyond the colours that aren't transparency. */
  otherChannels: number;
}

/**
 * Every reader comes through here, so they all refuse the same files: a project
 * can name an image that was never probed, or that was replaced since.
 */
export async function openImage(
  filePath: string,
  mime: ImageMime,
): Promise<OpenedImage> {
  const { size: bytes } = await stat(filePath);
  if (bytes > MAX_FILE_BYTES) {
    throw refused(
      `it is ${gigabytesRoundedUp(bytes)} GB, and the limit is 4 GB`,
    );
  }
  const isTiff = mime === "image/tiff";
  const tags = isTiff ? await readTiffTags(filePath) : undefined;
  if (tags !== undefined) refuseUnsupported(tags);
  const otherChannels =
    tags === undefined || hasTransparency(tags) ? 0 : extraChannels(tags);
  // The app has always applied a JPEG's or PNG's rotation tag and ignored a
  // TIFF's (design D1).
  return { ...(await openedWith(filePath, !isTiff)), tags, otherChannels };
}

/** How `sharp` opens every file, the app's own copies among them. */
export async function openedWith(
  filePath: string,
  autoOrient: boolean,
): Promise<Pick<OpenedImage, "image" | "metadata" | "width" | "height">> {
  const image = sharp(filePath, {
    autoOrient,
    // sharp stops at about 268 million pixels; the app limits bytes instead
    // (design D3).
    limitInputPixels: false,
    // The default, "warning", refuses JPEGs with harmless stray bytes, and
    // "truncated" would let a TIFF cut off in its pixels through.
    failOn: "error",
  });
  const metadata = await image.metadata();
  // sharp decodes 16-bit floating point to black without an error.
  if (metadata.depth !== "uchar" && metadata.depth !== "ushort") {
    throw new Error(`Unsupported sample type: ${metadata.depth}.`);
  }
  // `metadata.autoOrient` follows the rotation tag even when the option is off.
  const { width, height } = autoOrient ? metadata.autoOrient : metadata;
  return { image, metadata, width, height };
}

/** Of a TIFF, by what its colours are. */
const COLOUR_CHANNELS = new Map([
  // Gray, black first or white first, and a palette's index.
  [0, 1],
  [1, 1],
  [3, 1],
  [CMYK, 4],
]);

function extraChannels({ photometric, samplesPerPixel }: TiffTags): number {
  const colours = COLOUR_CHANNELS.get(photometric) ?? 3;
  return Math.max(0, samplesPerPixel - colours);
}

/**
 * Only what the file calls transparency: a second stain or a saved selection
 * would leave holes in the picture.
 */
function hasTransparency({ extraSample }: TiffTags): boolean {
  return extraSample === 1 || extraSample === 2;
}

/**
 * sharp decodes 32-bit TIFFs to white and signed ones half-transparent, both
 * without an error, so these have to be refused before it sees the file.
 */
function refuseUnsupported(tags: TiffTags): void {
  const { bitsPerSample, sampleFormat, compression, photometric } = tags;
  if (bitsPerSample > 8 && bitsPerSample !== 16) {
    throw refused(`${bitsPerSample}-bit images are not supported`);
  }
  if (sampleFormat === 2) {
    throw refused(`signed ${bitsPerSample}-bit images are not supported`);
  }
  // sharp gives it three channels or black, depending on the size.
  if (photometric === CIELAB) {
    throw refused("CIELab images are not supported");
  }
  if (hasTransparency(tags) && extraChannels(tags) > 1) {
    throw refused("transparency beside other extra channels is not supported");
  }
  if (!SUPPORTED_COMPRESSIONS.has(compression)) {
    const name = COMPRESSION_NAMES.get(compression);
    throw refused(
      name === undefined
        ? "its compression is not supported"
        : `${name} compression is not supported`,
    );
  }
}

function refused(reason: string): ImageRefusedError {
  return new ImageRefusedError("refused", reason);
}

export async function refusing<T>(
  filePath: string,
  work: () => Promise<T>,
): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (err instanceof ImageRefusedError) throw err;
    // sharp reports what the disk said with a message only, so ask the disk.
    const code = await openingError(filePath);
    if (code === "ENOENT") {
      throw new ImageRefusedError("missing", "the file is missing");
    }
    if (code === "EACCES" || code === "EPERM") {
      throw refused("you don't have permission to read it");
    }
    throw refused("the file is damaged or its format is not supported");
  }
}

async function openingError(filePath: string): Promise<string | undefined> {
  try {
    // `access` would do, but on Windows it doesn't ask for the permissions.
    await (await open(filePath, "r")).close();
    return undefined;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code;
  }
}
