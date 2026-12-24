import { bytesOf, readFully } from "./figure-file";

export type Kernel = "lanczos3" | "linear";

/** Uncompressed 16-bit pixels in an open file, in one run from `pixelsAt`. */
export interface Pixels16 {
  fd: number;
  pixelsAt: number;
  width: number;
  height: number;
  /** Grey or RGB, with or without alpha. */
  channels: number;
}

/** One direction of a resize, of which only a part is wanted. */
export interface ResizedAxis {
  /** All of the source, once resized. */
  resized: number;
  shownFrom: number;
  shown: number;
}

const KERNELS: Record<Kernel, { radius: number; at: (x: number) => number }> = {
  linear: { radius: 1, at: (x) => Math.max(0, 1 - Math.abs(x)) },
  lanczos3: {
    radius: 3,
    at: (x) => (Math.abs(x) < 3 ? sinc(x) * sinc(x / 3) : 0),
  },
};

/**
 * Resizes 16-bit pixels, and yields the rows as RGB over `base`. `sharp`
 * can't do it: it cuts its weights off after 12 bits, so that a flat area of
 * 12345 comes out as anything between 12309 and 12357, depending on the size.
 *
 * It holds only the source rows that one resized row is made of.
 */
export function* resizedRows(
  source: Pixels16,
  across: ResizedAxis,
  down: ResizedAxis,
  kernel: Kernel,
  base: readonly number[],
): Generator<Uint16Array> {
  const columns = weightsOf(source.width, across, kernel);
  const lines = weightsOf(source.height, down, kernel);
  const raw = new Uint16Array(source.width * source.channels);
  const flat = new Float32Array(source.width * 3);
  // A third of the work, and most 16-bit images are grey.
  const isGrey = source.channels === 1;
  const samples = isGrey ? 1 : 3;

  const held = Array.from(
    { length: lines.taps },
    () => new Float32Array(across.shown * samples),
  );
  const heldRow = new Int32Array(lines.taps).fill(-1);
  const rowOf = (y: number): Float32Array => {
    const row = held[y % lines.taps]!;
    if (heldRow[y % lines.taps] === y) return row;
    heldRow[y % lines.taps] = y;
    readFully(source.fd, bytesOf(raw), source.pixelsAt + y * raw.byteLength);
    flatten(raw, source.channels, base, flat, samples);
    resizeRow(flat, samples, columns, row);
    return row;
  };

  const sum = new Float64Array(across.shown * samples);
  for (let y = 0; y < down.shown; y++) {
    sum.fill(0);
    for (let tap = 0; tap < lines.taps; tap++) {
      const weight = lines.weights[y * lines.taps + tap]!;
      if (weight === 0) continue;
      const row = rowOf(lines.first[y]! + tap);
      for (let i = 0; i < sum.length; i++) sum[i]! += weight * row[i]!;
    }
    const out = new Uint16Array(across.shown * 3);
    for (let i = 0; i < out.length; i++) {
      const value = sum[isGrey ? (i / 3) | 0 : i]!;
      // Lanczos goes beyond both sides of an edge.
      out[i] = Math.min(65535, Math.max(0, Math.round(value)));
    }
    yield out;
  }
}

interface Weights {
  /** Source pixels per resized pixel. */
  taps: number;
  /** The first of them, for each resized pixel. */
  first: Int32Array;
  weights: Float64Array;
}

function weightsOf(
  length: number,
  { resized, shownFrom, shown }: ResizedAxis,
  kernel: Kernel,
): Weights {
  const { radius, at } = KERNELS[kernel];
  const step = length / resized;
  // Reducing averages all the source pixels that become one.
  const stretch = Math.max(1, step);
  const span = Math.floor(2 * radius * stretch) + 1;
  const taps = Math.min(span, length);
  const first = new Int32Array(shown);
  const weights = new Float64Array(shown * taps);
  for (let i = 0; i < shown; i++) {
    const centre = (shownFrom + i + 0.5) * step - 0.5;
    const from = Math.ceil(centre - radius * stretch);
    const start = Math.max(0, Math.min(from, length - taps));
    first[i] = start;
    let total = 0;
    for (let p = from; p < from + span; p++) {
      const weight = at((p - centre) / stretch);
      total += weight;
      // Beyond the image, its edge goes on.
      const inside = Math.max(0, Math.min(p, length - 1));
      weights[i * taps + inside - start]! += weight;
    }
    for (let tap = 0; tap < taps; tap++) weights[i * taps + tap]! /= total;
  }
  return { taps, first, weights };
}

function resizeRow(
  from: Float32Array,
  samples: number,
  { taps, first, weights }: Weights,
  into: Float32Array,
): void {
  for (let x = 0; x < first.length; x++) {
    for (let c = 0; c < samples; c++) {
      let at = first[x]! * samples + c;
      let sum = 0;
      for (let tap = x * taps; tap < (x + 1) * taps; tap++, at += samples) {
        sum += weights[tap]! * from[at]!;
      }
      into[x * samples + c] = sum;
    }
  }
}

/** Before resizing, or the colour of transparent pixels would show at edges. */
function flatten(
  from: Uint16Array,
  channels: number,
  base: readonly number[],
  into: Float32Array,
  samples: number,
): void {
  const hasAlpha = channels % 2 === 0;
  const isGrey = channels < 3;
  let to = 0;
  for (let at = 0; at < from.length; at += channels) {
    const alpha = hasAlpha ? from[at + channels - 1]! / 65535 : 1;
    for (let c = 0; c < samples; c++) {
      const value = from[at + (isGrey ? 0 : c)]!;
      into[to++] = value * alpha + base[c]! * (1 - alpha);
    }
  }
}

function sinc(x: number): number {
  return x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
}
