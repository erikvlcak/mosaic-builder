export interface TiffBytesOptions {
  width: number;
  height: number;
  bitsPerSample: number;
  sampleFormat?: number;
  compression?: number;
  photometric?: number;
  resolution?: {
    num: number;
    den: number;
    unit: number;
    /** The vertical one, where it differs. Classic TIFF only. */
    vertical?: number;
  };
  bigTiff?: boolean;
  littleEndian?: boolean;
  pixels: Uint8Array;
}

const SHORT = 3;
const LONG = 4;
const RATIONAL = 5;

/**
 * A one-channel, one-strip TIFF with its tag table before the pixels, as
 * microscope software writes it. sharp puts the table last, so its own files
 * lose their header when truncated and can't stand in for these.
 *
 * `pixels` is written as given while the strip keeps the length the dimensions
 * ask for, so a short array makes a truncated file.
 */
export function tiffBytes(opts: TiffBytesOptions): Buffer {
  const { width, height, bitsPerSample, resolution, pixels } = opts;
  const bigTiff = opts.bigTiff ?? false;
  const littleEndian = opts.littleEndian ?? true;
  const compression = opts.compression ?? 1;
  const stripBytes =
    compression === 1
      ? Math.ceil((width * bitsPerSample) / 8) * height
      : pixels.length;

  const tags: [tag: number, type: number, value: number][] = [
    [256, LONG, width],
    [257, LONG, height],
    [258, SHORT, bitsPerSample],
    [259, SHORT, compression],
    [262, SHORT, opts.photometric ?? 1],
    [273, LONG, 0],
    [277, SHORT, 1],
    [278, LONG, height],
    [279, LONG, stripBytes],
  ];
  if (resolution !== undefined) {
    const { num, vertical = num } = resolution;
    tags.push([282, RATIONAL, num], [283, RATIONAL, vertical]);
    tags.push([296, SHORT, resolution.unit]);
  }
  if (opts.sampleFormat !== undefined) {
    tags.push([339, SHORT, opts.sampleFormat]);
  }

  const tableAt = bigTiff ? 16 : 8;
  const countBytes = bigTiff ? 8 : 2;
  const entryBytes = bigTiff ? 20 : 12;
  const slotBytes = bigTiff ? 8 : 4;
  const rationalAt =
    tableAt + countBytes + tags.length * entryBytes + slotBytes;
  const pixelsAt = rationalAt + (resolution !== undefined && !bigTiff ? 16 : 0);

  const out = Buffer.alloc(pixelsAt + pixels.length);
  const view = new DataView(out.buffer, out.byteOffset, out.length);
  const u16 = (at: number, value: number) =>
    view.setUint16(at, value, littleEndian);
  const u32 = (at: number, value: number) =>
    view.setUint32(at, value, littleEndian);
  const word = (at: number, value: number) =>
    bigTiff
      ? view.setBigUint64(at, BigInt(value), littleEndian)
      : u32(at, value);

  out.write(littleEndian ? "II" : "MM", "latin1");
  u16(2, bigTiff ? 43 : 42);
  if (bigTiff) {
    u16(4, 8);
    word(8, tableAt);
    word(tableAt, tags.length);
  } else {
    word(4, tableAt);
    u16(tableAt, tags.length);
  }

  tags.forEach(([tag, type, value], i) => {
    const at = tableAt + countBytes + i * entryBytes;
    const slotAt = at + 4 + slotBytes;
    u16(at, tag);
    u16(at + 2, type);
    word(at + 4, 1);
    if (type === SHORT) {
      u16(slotAt, value);
    } else if (type === LONG) {
      u32(slotAt, tag === 273 ? pixelsAt : value);
    } else {
      const rational = bigTiff ? slotAt : rationalAt + (tag === 283 ? 8 : 0);
      if (!bigTiff) u32(slotAt, rational);
      u32(rational, value);
      u32(rational + 4, resolution!.den);
    }
  });
  out.set(pixels, pixelsAt);
  return out;
}
