import { open, type FileHandle } from "node:fs/promises";
import type { Calibration } from "../../renderer/model/pool";

export interface TiffTags {
  /** The first channel's: the tag can hold one value per channel. */
  bitsPerSample: number;
  /** 1 unsigned integer, 2 signed integer, 3 floating point. */
  sampleFormat: number;
  compression: number;
  /** What the colours are: 1 gray, 2 RGB, 3 palette, 5 CMYK, 8 CIELab, … */
  photometric: number;
  samplesPerPixel: number;
  /**
   * What the first channel beyond the colours is: 1 or 2 transparency, 0 the
   * file doesn't say. Many files leave the tag out.
   */
  extraSample: number;
  /** Pixels per `resolutionUnit`, always finite: x/0 counts as no tag. */
  xResolution?: number;
  yResolution?: number;
  /** 1 none, 2 inch, 3 centimetre. */
  resolutionUnit: number;
}

type ReadAt = (position: bigint, length: number) => Promise<DataView>;

interface TagTable {
  entries: DataView;
  littleEndian: boolean;
  bigTiff: boolean;
  readAt: ReadAt;
}

interface ValueType {
  bytes: number;
  read(view: DataView, at: number, littleEndian: boolean): number;
}

const VALUE_TYPES: Readonly<Record<number, ValueType>> = {
  // BYTE
  1: { bytes: 1, read: (view, at) => view.getUint8(at) },
  // SHORT
  3: { bytes: 2, read: (view, at, le) => view.getUint16(at, le) },
  // LONG
  4: { bytes: 4, read: (view, at, le) => view.getUint32(at, le) },
  // RATIONAL
  5: {
    bytes: 8,
    read: (view, at, le) => view.getUint32(at, le) / view.getUint32(at + 4, le),
  },
  // FLOAT
  11: { bytes: 4, read: (view, at, le) => view.getFloat32(at, le) },
  // DOUBLE
  12: { bytes: 8, read: (view, at, le) => view.getFloat64(at, le) },
  // LONG8
  16: { bytes: 8, read: (view, at, le) => Number(view.getBigUint64(at, le)) },
};

/** The most entries a classic TIFF can count. */
const MAX_ENTRIES = 65535;

const MICROMETERS_PER_INCH = 25400;
const MICROMETERS_PER_CM = 10000;

/** 21 µm per pixel, far coarser than any microscope's image. */
const MAX_PRINT_DPI = 1200;

/** How much two resolutions can differ by being rounded differently. */
const SAME_RESOLUTION = 0.001;

/**
 * The first image's tags. `sharp`'s metadata can't stand in for them: it
 * rounds the resolution to a whole number (large images design D7), and it
 * decodes some formats the app has to refuse without reporting an error.
 */
export async function readTiffTags(filePath: string): Promise<TiffTags> {
  const file = await open(filePath, "r");
  try {
    const { size } = await file.stat();
    const table = await readTagTable(boundedReader(file, size));
    const xResolution = await firstValue(table, 282);
    const yResolution = await firstValue(table, 283);
    return {
      // The standard's default is 1. The value only labels the image, and 8 is
      // the label such a file has always had here.
      bitsPerSample: (await firstValue(table, 258)) ?? 8,
      sampleFormat: (await firstValue(table, 339)) ?? 1,
      compression: (await firstValue(table, 259)) ?? 1,
      photometric: (await firstValue(table, 262)) ?? 1,
      samplesPerPixel: (await firstValue(table, 277)) ?? 1,
      extraSample: (await firstValue(table, 338)) ?? 0,
      ...(xResolution !== undefined && Number.isFinite(xResolution)
        ? { xResolution }
        : {}),
      ...(yResolution !== undefined && Number.isFinite(yResolution)
        ? { yResolution }
        : {}),
      // The standard's default is 2, inch. A file that names no unit gets no
      // calibration rather than a guessed one.
      resolutionUnit: (await firstValue(table, 296)) ?? 1,
    };
  } finally {
    await file.close();
  }
}

/**
 * None when a pixel isn't square: a calibration has one number for both
 * directions, and would be wrong as soon as the image is turned.
 */
export function calibrationFromTags(
  tags: Pick<TiffTags, "xResolution" | "yResolution" | "resolutionUnit">,
): Calibration | undefined {
  const { xResolution, resolutionUnit } = tags;
  if (xResolution === undefined || xResolution <= 0) return undefined;
  const { yResolution = xResolution } = tags;
  if (Math.abs(yResolution - xResolution) > xResolution * SAME_RESOLUTION) {
    return undefined;
  }
  if (resolutionUnit !== 2 && resolutionUnit !== 3) return undefined;
  const micrometersPerUnit =
    resolutionUnit === 2 ? MICROMETERS_PER_INCH : MICROMETERS_PER_CM;
  return {
    unit: "um",
    pixelsPerUnit: xResolution / micrometersPerUnit,
    source: "tiff-meta",
  };
}

/** Whether a file's scale may only say how large to print the image. */
export function isPrintResolution({ pixelsPerUnit }: Calibration): boolean {
  return pixelsPerUnit <= MAX_PRINT_DPI / MICROMETERS_PER_INCH;
}

function boundedReader(file: FileHandle, size: number): ReadAt {
  return async (position, length) => {
    // A corrupt BigTIFF offset can exceed what a number holds exactly, so it
    // is converted only once it is known to lie inside the file.
    if (position + BigInt(length) > BigInt(size)) {
      throw new Error("The TIFF points past the end of the file.");
    }
    const bytes = new Uint8Array(length);
    const { bytesRead } = await file.read(bytes, 0, length, Number(position));
    if (bytesRead < length) throw new Error("The TIFF could not be read.");
    return new DataView(bytes.buffer);
  };
}

async function readTagTable(readAt: ReadAt): Promise<TagTable> {
  const header = await readAt(0n, 16);
  const byteOrder = header.getUint16(0);
  const littleEndian = byteOrder === 0x4949;
  const magic = header.getUint16(2, littleEndian);
  if (
    (!littleEndian && byteOrder !== 0x4d4d) ||
    (magic !== 42 && magic !== 43)
  ) {
    throw new Error("Not a TIFF file.");
  }

  const bigTiff = magic === 43;
  const tableAt = bigTiff
    ? header.getBigUint64(8, littleEndian)
    : BigInt(header.getUint32(4, littleEndian));
  const countBytes = bigTiff ? 8 : 2;
  const countView = await readAt(tableAt, countBytes);
  const count = bigTiff
    ? countView.getBigUint64(0, littleEndian)
    : BigInt(countView.getUint16(0, littleEndian));
  // A corrupt BigTIFF count would otherwise allocate gigabytes.
  if (count > BigInt(MAX_ENTRIES)) {
    throw new Error("The TIFF's tag table is damaged.");
  }
  const entries = await readAt(
    tableAt + BigInt(countBytes),
    Number(count) * (bigTiff ? 20 : 12),
  );
  return { entries, littleEndian, bigTiff, readAt };
}

async function firstValue(
  table: TagTable,
  tag: number,
): Promise<number | undefined> {
  const { entries, littleEndian, bigTiff, readAt } = table;
  const entryBytes = bigTiff ? 20 : 12;
  const slotBytes = bigTiff ? 8 : 4;
  for (let at = 0; at < entries.byteLength; at += entryBytes) {
    if (entries.getUint16(at, littleEndian) !== tag) continue;

    const type = VALUE_TYPES[entries.getUint16(at + 2, littleEndian)];
    const word = (wordAt: number): bigint =>
      bigTiff
        ? entries.getBigUint64(wordAt, littleEndian)
        : BigInt(entries.getUint32(wordAt, littleEndian));
    const count = word(at + 4);
    if (type === undefined || count === 0n) return undefined;

    const slotAt = at + 4 + slotBytes;
    if (count * BigInt(type.bytes) <= BigInt(slotBytes)) {
      return type.read(entries, slotAt, littleEndian);
    }
    const value = await readAt(word(slotAt), type.bytes);
    return type.read(value, 0, littleEndian);
  }
  return undefined;
}
