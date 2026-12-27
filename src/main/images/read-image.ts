import type {
  FileStamp,
  ImageHeader,
  PreviewDto,
  WorkingCopyDto,
} from "../../preload/api";
import { fileStamp } from "../file-stamp";
import type { ImageMime } from "../mime";
import { realPathOf } from "../real-path";
import { openImage, refusing, type OpenedImage } from "./open-image";
import { usingPlainPixels } from "./plain-copy";
import { calibrationFromTags, isPrintResolution } from "./tiff-tags";

/** Longest side of the copy the editor draws from (design D2). */
export const WORKING_COPY_MAX_PX = 2048;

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
  { metadata, width, height, tags, otherChannels }: OpenedImage,
  stamp: FileStamp,
  realPath: string | undefined,
): ImageHeader {
  const scale = tags && calibrationFromTags(tags);
  return {
    width,
    height,
    bitDepth: metadata.depth === "ushort" ? 16 : 8,
    pages: metadata.pages ?? 1,
    // An RGB picture shows all of its colours without them.
    ...(otherChannels > 0 && isGray(metadata.space)
      ? { channels: 1 + otherChannels }
      : {}),
    ...(scale === undefined
      ? {}
      : isPrintResolution(scale)
        ? { printScale: scale }
        : { calibration: scale }),
    stamp,
    ...(realPath !== undefined ? { realPath } : {}),
  };
}

function isGray(space: string): boolean {
  return space === "b-w" || space === "grey16";
}

export function makeWorkingCopy(
  filePath: string,
  mime: ImageMime,
): Promise<WorkingCopyDto> {
  return refusing(filePath, async () => {
    const stamp = await fileStamp(filePath);
    const realPath = await realPathOf(filePath);
    const opened = await openImage(filePath, mime);
    const copy = await usingPlainPixels(opened, ({ image }) =>
      image
        .resize(WORKING_COPY_MAX_PX, WORKING_COPY_MAX_PX, {
          fit: "inside",
          withoutEnlargement: true,
        })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true }),
    );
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
    const opened = await openImage(filePath, mime);
    const { width, height } = opened;
    const webp = await usingPlainPixels(
      opened,
      ({ image }) =>
        image
          .resize(maxPx, maxPx, { fit: "inside", withoutEnlargement: true })
          // WebP keeps colour at half the size, which without `smartSubsample`
          // smears the thin coloured edges of a fluorescence image.
          .webp({ quality: 90, smartSubsample: true })
          // sharp's types name a generic Buffer that this @types/node lacks.
          .toBuffer() as Promise<Buffer>,
    );
    return { width, height, webp };
  });
}
