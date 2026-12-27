import { closeSync, openSync, readSync, writeSync } from "node:fs";
import type { ExportOverlay, PixelRect, Rgb } from "../../preload/api";
import { PIXEL_DPI, type ExportDepth } from "../../renderer/model/export-size";

export interface FigureFileOptions {
  width: number;
  height: number;
  depth: ExportDepth;
  /** What the figure starts out filled with. */
  base: Rgb;
}

type Samples = Uint8Array | Uint16Array;

const CHANNELS = 3;
/** About what a TIFF reader takes into memory at once. */
const STRIP_BYTES = 1 << 20;
/** What this file takes into memory at once. */
const BLOCK_BYTES = 1 << 25;
/** 0–255 spread over 0–65535, so that white stays white. */
const TO_16_BIT = 257;

const SHORT = 3;
const LONG = 4;
const RATIONAL = 5;

/**
 * The figure while an export builds it: an uncompressed TIFF, so that any part
 * can be written and read by its position and the whole never has to fit in
 * memory. A TIFF export is this very file; the other formats are encoded from
 * it (large images, design D10).
 *
 * All calls block, for seconds in a large figure: never use it in the main
 * process.
 */
export class FigureFile {
  readonly width: number;
  readonly height: number;
  readonly depth: ExportDepth;
  /** From an 8-bit value to one of this file's. */
  readonly sampleScale: number;
  /** The base colour in this file's depth. */
  readonly baseSamples: readonly number[];
  readonly bytesPerPixel: number;
  readonly rowBytes: number;
  private readonly fd: number;
  private readonly pixelsAt: number;

  constructor(
    readonly filePath: string,
    { width, height, depth, base }: FigureFileOptions,
  ) {
    this.width = width;
    this.height = height;
    this.depth = depth;
    this.sampleScale = depth === 16 ? TO_16_BIT : 1;
    this.baseSamples = base.map((v) => v * this.sampleScale);
    this.bytesPerPixel = CHANNELS * (depth / 8);
    this.rowBytes = width * this.bytesPerPixel;
    const header = tiffHeader(width, height, depth, this.rowBytes);
    this.pixelsAt = header.length;
    this.fd = openSync(filePath, "w+");
    this.write(header, 0);
    this.fillRect({ x: 0, y: 0, width, height }, base);
  }

  /** As many rows as fit in memory at once, at least one. */
  get blockRows(): number {
    return Math.max(1, Math.floor(BLOCK_BYTES / this.rowBytes));
  }

  /** A buffer for pixels of this file, little-endian as in the file. */
  samples(pixels: number): Samples {
    const count = pixels * CHANNELS;
    return this.depth === 16 ? new Uint16Array(count) : new Uint8Array(count);
  }

  readRows(y: number, rows: number): Samples {
    const out = this.samples(this.width * rows);
    this.read(bytesOf(out), this.position(0, y));
    return out;
  }

  writeRect({ x, y, width, height }: PixelRect, pixels: Samples): void {
    const bytes = bytesOf(pixels);
    const lineBytes = width * this.bytesPerPixel;
    if (width === this.width) {
      this.write(bytes, this.position(0, y));
      return;
    }
    for (let row = 0; row < height; row++) {
      const line = bytes.subarray(row * lineBytes, (row + 1) * lineBytes);
      this.write(line, this.position(x, y + row));
    }
  }

  fillRect({ x, y, width, height }: PixelRect, color: Rgb): void {
    if (width === 0 || height === 0) return;
    const fitting = Math.floor(BLOCK_BYTES / (width * this.bytesPerPixel));
    const rows = Math.min(height, Math.max(1, fitting));
    const block = this.samples(width * rows);
    for (let i = 0; i < block.length; i++) {
      block[i] = color[i % CHANNELS]! * this.sampleScale;
    }
    for (let done = 0; done < height; done += rows) {
      const left = Math.min(rows, height - done);
      this.writeRect(
        { x, y: y + done, width, height: left },
        block.subarray(0, width * left * CHANNELS),
      );
    }
  }

  /** Paints 8-bit RGBA over what is there, as a canvas would. */
  blend({ x, y, width, height, rgba }: ExportOverlay): void {
    const line = this.samples(width);
    for (let row = 0; row < height; row++) {
      const from = row * width * 4;
      if (!anyAlpha(rgba, from, width)) continue;
      const at = this.position(x, y + row);
      this.read(bytesOf(line), at);
      for (let i = 0; i < width; i++) {
        const alpha = rgba[from + i * 4 + 3]! / 255;
        if (alpha === 0) continue;
        for (let c = 0; c < CHANNELS; c++) {
          const over = rgba[from + i * 4 + c]! * this.sampleScale;
          const under = line[i * CHANNELS + c]!;
          line[i * CHANNELS + c] = Math.round(
            over * alpha + under * (1 - alpha),
          );
        }
      }
      this.write(bytesOf(line), at);
    }
  }

  close(): void {
    closeSync(this.fd);
  }

  private position(x: number, y: number): number {
    return this.pixelsAt + y * this.rowBytes + x * this.bytesPerPixel;
  }

  private write(bytes: Uint8Array, at: number): void {
    writeFully(this.fd, bytes, at);
  }

  private read(into: Uint8Array, at: number): void {
    readFully(this.fd, into, at);
  }
}

/** One call may take fewer bytes than given. */
export function writeFully(fd: number, bytes: Uint8Array, at: number): void {
  for (let done = 0; done < bytes.length; ) {
    done += writeSync(fd, bytes, done, bytes.length - done, at + done);
  }
}

/** One call may give fewer bytes than asked for. */
export function readFully(fd: number, into: Uint8Array, at: number): void {
  for (let done = 0; done < into.length; ) {
    const got = readSync(fd, into, done, into.length - done, at + done);
    if (got === 0) throw new Error("The file ended early.");
    done += got;
  }
}

export function bytesOf(samples: Samples): Uint8Array {
  return new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
}

function anyAlpha(rgba: Uint8Array, from: number, width: number): boolean {
  for (let i = 0; i < width; i++) {
    if (rgba[from + i * 4 + 3] !== 0) return true;
  }
  return false;
}

/**
 * Everything before the pixels. The pixels then follow in one run, but are
 * declared in strips: a reader takes in a strip at a time, and one strip for
 * the whole figure would cost it gigabytes.
 */
function tiffHeader(
  width: number,
  height: number,
  depth: ExportDepth,
  rowBytes: number,
): Buffer {
  const rowsPerStrip = Math.max(1, Math.floor(STRIP_BYTES / rowBytes));
  const strips = Math.ceil(height / rowsPerStrip);
  const tags: [tag: number, type: number, values: number[]][] = [
    [256, LONG, [width]],
    [257, LONG, [height]],
    [258, SHORT, [depth, depth, depth]],
    [259, SHORT, [1]],
    [262, SHORT, [2]],
    [273, LONG, new Array<number>(strips).fill(0)],
    [277, SHORT, [CHANNELS]],
    [278, LONG, [rowsPerStrip]],
    [279, LONG, new Array<number>(strips).fill(rowsPerStrip * rowBytes)],
    [282, RATIONAL, [PIXEL_DPI, 1]],
    [283, RATIONAL, [PIXEL_DPI, 1]],
    [296, SHORT, [2]],
  ];
  const tableBytes = 8 + 2 + tags.length * 12 + 4;
  const sizeOf = (type: number, values: number[]) =>
    values.length * (type === SHORT ? 2 : 4);
  let end = tableBytes;
  const valuesAt = tags.map(([, type, values]) => {
    const size = sizeOf(type, values);
    if (size <= 4) return null;
    const at = end;
    end += size + (size % 2);
    return at;
  });
  // 16-bit pixels have to start at an even position.
  const pixelsAt = end;

  const [, , , , , offsets, , , sizes] = tags;
  for (let i = 0; i < strips; i++) {
    offsets![2][i] = pixelsAt + i * rowsPerStrip * rowBytes;
  }
  sizes![2][strips - 1] = (height - (strips - 1) * rowsPerStrip) * rowBytes;

  const out = Buffer.alloc(pixelsAt);
  out.write("II", "latin1");
  out.writeUInt16LE(42, 2);
  out.writeUInt32LE(8, 4);
  out.writeUInt16LE(tags.length, 8);
  tags.forEach(([tag, type, values], i) => {
    const at = 10 + i * 12;
    out.writeUInt16LE(tag, at);
    out.writeUInt16LE(type, at + 2);
    out.writeUInt32LE(type === RATIONAL ? 1 : values.length, at + 4);
    const elsewhere = valuesAt[i] ?? null;
    if (elsewhere !== null) out.writeUInt32LE(elsewhere, at + 8);
    let to = elsewhere ?? at + 8;
    for (const value of values) {
      to =
        type === SHORT
          ? out.writeUInt16LE(value, to)
          : out.writeUInt32LE(value, to);
    }
  });
  return out;
}
