/** The kinds of curve a gray ICC profile can have. */
export type GrayCurve =
  | { gamma: number }
  /** Evenly spread values from 0 to 1. */
  | { table: readonly number[] }
  /** As sRGB's: a power with a straight start. */
  | {
      parametric: readonly [
        g: number,
        a: number,
        b: number,
        c: number,
        d: number,
      ];
    };

/** A small gray display profile, complete enough for sharp to convert by. */
export function grayProfile(curve: GrayCurve): Buffer {
  const white = tagData("XYZ ", [0.9642, 1, 0.8249].map(fixed));
  const tone = curveData(curve);
  const tags = [
    ["wtpt", white],
    ["kTRC", tone],
  ] as const;
  const tableBytes = 4 + tags.length * 12;
  const size = 128 + tableBytes + white.length + tone.length;
  const out = Buffer.alloc(size);
  out.writeUInt32BE(size, 0);
  out.writeUInt32BE(0x02400000, 8);
  out.write("mntrGRAYXYZ ", 12, "latin1");
  out.write("acsp", 36, "latin1");
  [0.9642, 1, 0.8249].forEach((v, i) => out.writeInt32BE(fixed(v), 68 + i * 4));
  out.writeUInt32BE(tags.length, 128);
  let at = 128 + tableBytes;
  tags.forEach(([name, data], i) => {
    out.write(name, 132 + i * 12, "latin1");
    out.writeUInt32BE(at, 136 + i * 12);
    out.writeUInt32BE(data.length, 140 + i * 12);
    out.set(data, at);
    at += data.length;
  });
  return out;
}

const fixed = (value: number): number => Math.round(value * 65536);

function tagData(type: string, values: readonly number[]): Buffer {
  const data = Buffer.alloc(8 + values.length * 4);
  data.write(type, 0, "latin1");
  values.forEach((v, i) => data.writeInt32BE(v, 8 + i * 4));
  return data;
}

function curveData(curve: GrayCurve): Buffer {
  if ("parametric" in curve) {
    const data = tagData("para", [0, ...curve.parametric.map(fixed)]);
    // The function with these five parameters.
    data.writeUInt16BE(3, 8);
    return data;
  }
  const values =
    "gamma" in curve
      ? [Math.round(curve.gamma * 256)]
      : curve.table.map((v) => Math.round(v * 65535));
  // Tags start at whole groups of four bytes.
  const data = Buffer.alloc(12 + Math.ceil(values.length / 2) * 4);
  data.write("curv", 0, "latin1");
  data.writeUInt32BE(values.length, 8);
  values.forEach((v, i) => data.writeUInt16BE(v, 12 + i * 2));
  return data;
}
