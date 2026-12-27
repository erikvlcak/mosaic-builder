import { access, stat } from "node:fs/promises";
import sharp, { type Metadata, type Sharp } from "sharp";
import type {
  FileStamp,
  ImageHeader,
  PreviewDto,
  WorkingCopyDto,
} from "../../preload/api";
import {
  gigabytesRoundedUp,
  MAX_FILE_BYTES,
} from "../../renderer/model/file-size";
import { fileStamp } from "../file-stamp";
import type { ImageMime } from "../mime";
import { realPathOf } from "../real-path";
import { ImageRefusedError } from "./refused";
import {
  calibrationFromTags,
  isPrintResolution,
  readTiffTags,
  type TiffTags,
} from "./tiff-tags";

/** Longest side of the copy the editor draws from (design D2). */
export const WORKING_COPY_MAX_PX = 2048;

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

interface OpenedImage {
  image: Sharp;
  metadata: Metadata;
  /** The size it is decoded to, after a JPEG's or PNG's rotation tag. */
  width: number;
  height: number;
  /** Only a TIFF has them. */
  tags: TiffTags | undefined;
}

export function probeImage(
  filePath: string,
  mime: ImageMime,
): Promise<ImageHeader> {
  return refusing(filePath, async () => {
    const stamp = await fileStamp(filePath);
    const realPath = await realPathOf(filePath);
    return headerOf(await openImage(filePath, mime), stamp, realPath);
  });
}

function headerOf(
  { metadata, width, height, tags }: OpenedImage,
  stamp: FileStamp,
  realPath: string | undefined,
): ImageHeader {
  const scale = tags && calibrationFromTags(tags);
  return {
    width,
    height,
    bitDepth: metadata.depth === "ushort" ? 16 : 8,
    pages: metadata.pages ?? 1,
    ...(scale === undefined
      ? {}
      : isPrintResolution(scale)
        ? { printScale: scale }
        : { calibration: scale }),
    stamp,
    ...(realPath !== undefined ? { realPath } : {}),
  };
}

export function makeWorkingCopy(
  filePath: string,
  mime: ImageMime,
): Promise<WorkingCopyDto> {
  return refusing(filePath, async () => {
    const stamp = await fileStamp(filePath);
    const realPath = await realPathOf(filePath);
    const opened = await openImage(filePath, mime);
    const copy = await opened.image
      .resize(WORKING_COPY_MAX_PX, WORKING_COPY_MAX_PX, {
        fit: "inside",
        withoutEnlargement: true,
      })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    return {
      width: copy.info.width,
      height: copy.info.height,
      // sharp's types name a generic Buffer that this @types/node lacks.
      rgba: copy.data as Buffer,
      header: headerOf(opened, stamp, realPath),
    };
  });
}

export function makePreview(
  filePath: string,
  mime: ImageMime,
  maxPx: number,
): Promise<PreviewDto> {
  return refusing(filePath, async () => {
    const { image, width, height } = await openImage(filePath, mime);
    const webp = (await image
      .resize(maxPx, maxPx, { fit: "inside", withoutEnlargement: true })
      // WebP keeps colour at half the size, which without `smartSubsample`
      // smears the thin coloured edges of a fluorescence image.
      .webp({ quality: 90, smartSubsample: true })
      // sharp's types name a generic Buffer that this @types/node lacks.
      .toBuffer()) as Buffer;
    return { width, height, webp };
  });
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

  const image = sharp(filePath, {
    // The app has always applied a JPEG's or PNG's rotation tag and ignored a
    // TIFF's (design D1).
    autoOrient: !isTiff,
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
  const { width, height } = isTiff ? metadata : metadata.autoOrient;
  return { image, metadata, width, height, tags };
}

/**
 * sharp decodes 32-bit TIFFs to white and signed ones half-transparent, both
 * without an error, so these have to be refused before it sees the file.
 */
function refuseUnsupported(tags: TiffTags): void {
  const { bitsPerSample, sampleFormat, compression } = tags;
  if (bitsPerSample > 8 && bitsPerSample !== 16) {
    throw refused(`${bitsPerSample}-bit images are not supported`);
  }
  if (sampleFormat === 2) {
    throw refused(`signed ${bitsPerSample}-bit images are not supported`);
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
    // sharp reports a missing file with a message only, so ask the disk.
    if (await isMissing(filePath)) {
      throw new ImageRefusedError("missing", "the file is missing");
    }
    throw refused("the file is damaged or its format is not supported");
  }
}

async function isMissing(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return false;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "ENOENT";
  }
}
