import { closeSync, openSync, rmSync } from "node:fs";
import type { Sharp } from "sharp";
import type { ExportPicture, PixelRect } from "../../preload/api";
import type { ExportDepth } from "../../renderer/model/export-size";
import { openImage, refusing } from "../images/open-image";
import { PIXELS_AT, withPlainPixels } from "../images/plain-copy";
import { bytesOf, readFully, writeFully, type FigureFile } from "./figure-file";
import { resizedRows, type Kernel, type ResizedAxis } from "./resize-16-bit";

/** Pixels turned and written at once. */
const BLOCK_PIXELS = 1 << 22;

/** The visible part of a picture, resized but not yet turned. */
interface ResizedPart {
  file: string;
  /** Where its pixels start in the file, in bytes. */
  pixelsAt: number;
  width: number;
  height: number;
  /** 4 when the original has transparency. */
  channels: number;
  depth: ExportDepth;
}

/**
 * Paints one placed image from its original. The part that shows goes through
 * `scratchPath`: resized in memory it could take gigabytes, because an
 * enlarged picture has more pixels than its file. After a failure the scratch
 * files are still there.
 */
export async function paintPicture(
  figure: FigureFile,
  picture: ExportPicture,
  scratchPath: string,
): Promise<void> {
  const shown = shownRect(picture);
  if (shown === null) return;
  const part = await resizeShownPart(figure, picture, shown, scratchPath);
  copyTurned(figure, picture, shown, part);
  rmSync(scratchPath);
  rmSync(cropPath(scratchPath), { force: true });
  rmSync(plainPath(scratchPath), { force: true });
}

/**
 * The panel's edge and the image's can be one line that two sums put on either
 * side of half a pixel, and the gutter would show between them.
 */
const SAME_EDGE = 1e-6;

/** The whole output pixels the image covers inside its panel. */
function shownRect({ clip, target }: ExportPicture): PixelRect | null {
  const start = (edge: number) => Math.round(edge - SAME_EDGE);
  const end = (edge: number) => Math.round(edge + SAME_EDGE);
  const x = Math.max(clip.x, start(target.x));
  const y = Math.max(clip.y, start(target.y));
  const right = Math.min(clip.x + clip.width, end(target.x + target.width));
  const bottom = Math.min(clip.y + clip.height, end(target.y + target.height));
  if (right <= x || bottom <= y) return null;
  return { x, y, width: right - x, height: bottom - y };
}

function resizeShownPart(
  figure: FigureFile,
  picture: ExportPicture,
  shown: PixelRect,
  scratchPath: string,
): Promise<ResizedPart> {
  return refusing(picture.filePath, async () => {
    const { image, metadata, width, height } = await withPlainPixels(
      await openImage(picture.filePath, picture.mime),
      plainPath(scratchPath),
    );
    const crop = picture.crop ?? { x: 0, y: 0, w: 1, h: 1 };
    const onSide = isOnSide(picture);
    const { target } = picture;
    const before = unturned(picture, shown);
    const across = resizedAxis({
      cropStart: crop.x * width,
      cropLength: crop.w * width,
      sourceLength: width,
      targetLength: onSide ? target.height : target.width,
      shownStart: before.x,
      shownLength: before.width,
    });
    const down = resizedAxis({
      cropStart: crop.y * height,
      cropLength: crop.h * height,
      sourceLength: height,
      targetLength: onSide ? target.width : target.height,
      shownStart: before.y,
      shownLength: before.height,
    });
    const resizes =
      across.resized !== across.length || down.resized !== down.length;
    const reduces =
      across.resized < across.length && down.resized < down.length;
    // The sharper one invents values beyond the original's at an edge it
    // enlarges, and those would show as halos.
    const kernel: Kernel = reduces ? "lanczos3" : "linear";
    const depth: ExportDepth =
      figure.depth === 16 && metadata.depth === "ushort" ? 16 : 8;

    image.extract({
      left: across.from,
      top: down.from,
      width: across.length,
      height: down.length,
    });
    if (depth === 16 && metadata.hasProfile) {
      // Otherwise sharp leaves the pixels in a wider colour space of its own,
      // and the exported colours differ from the editor's.
      image.withIccProfile("srgb", { attach: false });
    }
    if (depth === 16 && resizes) {
      // On the way to grey, sharp gets a grey image's own profile wrong.
      const isGrey = metadata.space === "grey16" && !metadata.hasProfile;
      const source = await saved(
        image.toColourspace(isGrey ? "grey16" : "rgb16"),
        cropPath(scratchPath),
      );
      const { baseSamples } = figure;
      return resized16(source, across, down, kernel, baseSamples, scratchPath);
    }
    if (resizes) {
      image.resize(across.resized, down.resized, { fit: "fill", kernel });
    }
    image.extract({
      left: across.shownFrom,
      top: down.shownFrom,
      width: across.shown,
      height: down.shown,
    });
    const space = depth === 16 ? "rgb16" : "srgb";
    const part = await saved(image.toColourspace(space), scratchPath);
    return { ...part, depth };
  });
}

async function saved(image: Sharp, file: string) {
  const { width, height, channels } = await image
    .tiff({ compression: "none", bigtiff: true })
    .toFile(file);
  return { file, pixelsAt: PIXELS_AT, width, height, channels };
}

function resized16(
  source: Omit<ResizedPart, "depth">,
  across: ResizedAxis,
  down: ResizedAxis,
  kernel: Kernel,
  base: readonly number[],
  file: string,
): ResizedPart {
  const from = openSync(source.file, "r");
  try {
    const to = openSync(file, "w");
    try {
      let at = 0;
      const pixels = { ...source, fd: from };
      for (const row of resizedRows(pixels, across, down, kernel, base)) {
        writeFully(to, bytesOf(row), at);
        at += row.byteLength;
      }
    } finally {
      closeSync(to);
    }
  } finally {
    closeSync(from);
  }
  const { shown: width } = across;
  const { shown: height } = down;
  return { file, pixelsAt: 0, width, height, channels: 3, depth: 16 };
}

/** Where a 16-bit crop waits to be resized. */
function cropPath(scratchPath: string): string {
  return `${scratchPath}.crop`;
}

/** For an original whose pixels sharp can't read rightly itself. */
function plainPath(scratchPath: string): string {
  return `${scratchPath}.plain`;
}

interface AxisInput {
  /** The crop in source px, fractional. */
  cropStart: number;
  cropLength: number;
  sourceLength: number;
  /** What the crop becomes in the figure, fractional. */
  targetLength: number;
  /** The shown part, from the start of the resized crop. */
  shownStart: number;
  shownLength: number;
}

/**
 * sharp cuts and resizes in whole pixels only. So the cut is widened to whole
 * source pixels, and what that adds is left out again after resizing: rounding
 * the crop itself would move an image enlarged 10 times by up to 5 px.
 */
function resizedAxis(a: AxisInput) {
  const scale = a.targetLength / a.cropLength;
  const from = Math.min(Math.floor(a.cropStart), a.sourceLength - 1);
  const to = Math.min(Math.ceil(a.cropStart + a.cropLength), a.sourceLength);
  const length = Math.max(1, to - from);
  const resized = Math.max(Math.round(length * scale), a.shownLength);
  const shownFrom = Math.round(a.shownStart + (a.cropStart - from) * scale);
  return {
    from,
    length,
    resized,
    shown: a.shownLength,
    shownFrom: Math.max(0, Math.min(shownFrom, resized - a.shownLength)),
  };
}

function isOnSide({ rotation }: ExportPicture): boolean {
  return rotation === 90 || rotation === 270;
}

/**
 * Where `shown` lies on the image before it is flipped and rotated, measured
 * from the image's own top left corner.
 */
function unturned(picture: ExportPicture, shown: PixelRect): PixelRect {
  const { target, rotation, flipH, flipV } = picture;
  const left = shown.x - target.x;
  const top = shown.y - target.y;
  const right = target.width - left - shown.width;
  const bottom = target.height - top - shown.height;
  // The far edges belong to the opposite direction, for a flip.
  const [x, farX, y, farY] = {
    0: [left, right, top, bottom],
    90: [top, bottom, right, left],
    180: [right, left, bottom, top],
    270: [bottom, top, left, right],
  }[rotation] as [number, number, number, number];
  const onSide = isOnSide(picture);
  return {
    x: flipH ? farX : x,
    y: flipV ? farY : y,
    width: onSide ? shown.height : shown.width,
    height: onSide ? shown.width : shown.height,
  };
}

function copyTurned(
  figure: FigureFile,
  picture: ExportPicture,
  shown: PixelRect,
  part: ResizedPart,
): void {
  const fd = openSync(part.file, "r");
  try {
    const rows = Math.max(1, Math.floor(BLOCK_PIXELS / shown.width));
    for (let top = 0; top < shown.height; top += rows) {
      const height = Math.min(rows, shown.height - top);
      const block = { ...shown, y: shown.y + top, height };
      figure.writeRect(
        block,
        turnedBlock(figure, picture, shown, part, fd, block),
      );
    }
  } finally {
    closeSync(fd);
  }
}

function turnedBlock(
  figure: FigureFile,
  { rotation, flipH, flipV }: ExportPicture,
  shown: PixelRect,
  part: ResizedPart,
  fd: number,
  block: PixelRect,
) {
  // One step right and one step down in the figure, as steps on the image.
  const right = { 0: [1, 0], 90: [0, -1], 180: [-1, 0], 270: [0, 1] }[rotation];
  const down = { 0: [0, 1], 90: [1, 0], 180: [0, -1], 270: [-1, 0] }[rotation];
  const mirror = [flipH ? -1 : 1, flipV ? -1 : 1];
  const [rightX = 0, rightY = 0] = right.map((s, i) => s * mirror[i]!);
  const [downX = 0, downY = 0] = down.map((s, i) => s * mirror[i]!);

  const top = block.y - shown.y;
  const cornerX = rightX + downX > 0 ? 0 : part.width - 1;
  const cornerY = rightY + downY > 0 ? 0 : part.height - 1;
  const startX = cornerX + downX * top;
  const startY = cornerY + downY * top;
  const endX = startX + rightX * (block.width - 1) + downX * (block.height - 1);
  const endY = startY + rightY * (block.width - 1) + downY * (block.height - 1);
  const area = {
    x: Math.min(startX, endX),
    y: Math.min(startY, endY),
    width: Math.abs(endX - startX) + 1,
    height: Math.abs(endY - startY) + 1,
  };
  const from = readArea(fd, part, area);

  const { channels } = part;
  // Most pictures: nothing is turned, blended or widened, so `area` is already
  // the block. The loop below would copy it sample by sample.
  const isPlain = channels === 3 && part.depth === figure.depth;
  if (isPlain && rightX === 1 && downY === 1) return from;

  const start = ((startY - area.y) * area.width + startX - area.x) * channels;
  const stepRight = (rightY * area.width + rightX) * channels;
  const stepDown = (downY * area.width + downX) * channels;
  // A 16-bit part only ever goes into a 16-bit figure.
  const widen = part.depth === 8 ? figure.sampleScale : 1;
  const opaque = part.depth === 16 ? 65535 : 255;
  const base = figure.baseSamples;

  const out = figure.samples(block.width * block.height);
  let to = 0;
  for (let row = 0; row < block.height; row++) {
    let at = start + row * stepDown;
    for (let column = 0; column < block.width; column++) {
      const alpha = channels === 4 ? from[at + 3]! / opaque : 1;
      for (let c = 0; c < 3; c++) {
        const value = from[at + c]! * widen;
        out[to++] =
          alpha === 1
            ? value
            : Math.round(value * alpha + base[c]! * (1 - alpha));
      }
      at += stepRight;
    }
  }
  return out;
}

function readArea(fd: number, part: ResizedPart, area: PixelRect) {
  const count = area.width * area.height * part.channels;
  const samples =
    part.depth === 16 ? new Uint16Array(count) : new Uint8Array(count);
  const bytes = bytesOf(samples);
  const pixelBytes = part.channels * (part.depth / 8);
  const lineBytes = area.width * pixelBytes;
  const position = (row: number) =>
    part.pixelsAt + ((area.y + row) * part.width + area.x) * pixelBytes;
  if (area.width === part.width) {
    readFully(fd, bytes, position(0));
    return samples;
  }
  for (let row = 0; row < area.height; row++) {
    const line = bytes.subarray(row * lineBytes, (row + 1) * lineBytes);
    readFully(fd, line, position(row));
  }
  return samples;
}
