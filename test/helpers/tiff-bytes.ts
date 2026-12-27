export interface TiffBytesOptions {
  width: number;
  height: number;
  bitsPerSample: number;
  sampleFormat?: number;
  compression?: number;
  photometric?: number;
  /** One after the other in each pixel. */
  channels?: number;
  /** What the channels beyond the colours are: 0 unspecified, 2 transparency. */
  extraSamples?: [number] | [number, number];
  /** A colour profile. Classic TIFF only. */
  icc?: Uint8Array;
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
const UNDEFINED = 7;

/**
 * A one-strip TIFF, of one channel by default, with its tag table before the pixels, as
 * microscope software writes it. sharp puts the table last, so its own files
 * lose their header when truncated and can't stand in for these.
 *
 * `pixels` is written as given while the strip keeps the length the dimensions
 * ask for, so a short array makes a truncated file.
 */
export function tiffBytes(opts: TiffBytesOptions): Buffer {
  const { width, height, bitsPerSample, resolution, pixels, icc } = opts;
  const { channels = 1, extraSamples } = opts;
  const bigTiff = opts.bigTiff ?? false;
  const littleEndian = opts.littleEndian ?? true;
  const compression = opts.compression ?? 1;
  const stripBytes =
    compression === 1
      ? Math.ceil((width * channels * bitsPerSample) / 8) * height
      : pixels.length;

  const tags: [tag: number, type: number, value: number][] = [
    [256, LONG, width],
    [257, LONG, height],
    [258, SHORT, bitsPerSample],
    [259, SHORT, compression],
    [262, SHORT, opts.photometric ?? 1],
    [273, LONG, 0],
    [277, SHORT, channels],
    [278, LONG, height],
    [279, LONG, stripBytes],
  ];
  if (resolution !== undefined) {
    const { num, vertical = num } = resolution;
    tags.push([282, RATIONAL, num], [283, RATIONAL, vertical]);
    tags.push([296, SHORT, resolution.unit]);
  }
  if (extraSamples !== undefined) {
    const [first, second = 0] = extraSamples;
    tags.push([338, SHORT, first + second * 65536]);
  }
  if (opts.sampleFormat !== undefined) {
    tags.push([339, SHORT, opts.sampleFormat]);
  }
  if (icc !== undefined) tags.push([34675, UNDEFINED, 0]);

  const tableAt = bigTiff ? 16 : 8;
  const countBytes = bigTiff ? 8 : 2;
  const entryBytes = bigTiff ? 20 : 12;
  const slotBytes = bigTiff ? 8 : 4;
  const rationalAt =
    tableAt + countBytes + tags.length * entryBytes + slotBytes;
  const pixelsAt = rationalAt + (resolution !== undefined && !bigTiff ? 16 : 0);

  const out = Buffer.alloc(pixelsAt + pixels.length + (icc?.length ?? 0));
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
    if (type === UNDEFINED) {
      word(at + 4, icc!.length);
      u32(slotAt, pixelsAt + pixels.length);
    } else if (tag === 338) {
      // Both fit in the slot.
      word(at + 4, extraSamples!.length);
      u16(slotAt, value % 65536);
      u16(slotAt + 2, Math.floor(value / 65536));
    } else if (type === SHORT) {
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
  if (icc !== undefined) out.set(icc, pixelsAt + pixels.length);
  return out;
}
