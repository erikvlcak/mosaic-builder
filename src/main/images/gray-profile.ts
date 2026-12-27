/** From a sample, 0–1, to its light, 0–1. */
type Curve = (value: number) => number;

/**
 * What each 16-bit sample of a gray image with this ICC profile is in sRGB.
 * Undefined for a profile that can't be read, whose image stays as it is.
 *
 * `sharp` converts by a profile, except for 16-bit gray.
 */
export function srgbSamples(icc: Uint8Array): Uint16Array | undefined {
  const profile = new DataView(icc.buffer, icc.byteOffset, icc.byteLength);
  let light: Curve | undefined;
  try {
    light = lightCurve(profile);
  } catch {
    // It points past its own end.
    return undefined;
  }
  if (light === undefined) return undefined;
  const samples = new Uint16Array(65536);
  for (let i = 0; i < samples.length; i++) {
    const lit = Math.min(1, Math.max(0, light(i / 65535)));
    samples[i] = Math.round(srgbEncoded(lit) * 65535);
  }
  return samples;
}

function srgbEncoded(light: number): number {
  return light <= 0.0031308
    ? light * 12.92
    : 1.055 * light ** (1 / 2.4) - 0.055;
}

const HEADER_BYTES = 128;

function lightCurve(profile: DataView): Curve | undefined {
  if (name(profile, 16) !== "GRAY") return undefined;
  const tags = profile.getUint32(HEADER_BYTES);
  for (let i = 0; i < tags; i++) {
    const at = HEADER_BYTES + 4 + i * 12;
    if (name(profile, at) !== "kTRC") continue;
    const curve = curveAt(profile, profile.getUint32(at + 4));
    // The curve leads to the profile's own neutral space, which can be Lab.
    if (name(profile, 20) !== "Lab ") return curve;
    return curve && ((value) => lightOf(curve(value)));
  }
  return undefined;
}

/** Of a CIE lightness, 0–1. */
function lightOf(lightness: number): number {
  const f = (lightness * 100 + 16) / 116;
  return f > 6 / 29 ? f ** 3 : (f - 4 / 29) * 3 * (6 / 29) ** 2;
}

function curveAt(profile: DataView, at: number): Curve | undefined {
  switch (name(profile, at)) {
    case "curv":
      return sampledCurve(profile, at);
    case "para":
      return parametricCurve(profile, at);
    default:
      return undefined;
  }
}

function sampledCurve(profile: DataView, at: number): Curve {
  const count = profile.getUint32(at + 8);
  if (count === 0) return (value) => value;
  const entry = (i: number): number => profile.getUint16(at + 12 + i * 2);
  if (count === 1) {
    const gamma = entry(0) / 256;
    return (value) => value ** gamma;
  }
  const table = Array.from({ length: count }, (_, i) => entry(i) / 65535);
  return (value) => {
    const place = value * (count - 1);
    const below = Math.min(Math.floor(place), count - 2);
    const [low = 0, high = 0] = table.slice(below, below + 2);
    return low + (high - low) * (place - below);
  };
}

/** How many numbers each kind of function has, by its number in the file. */
const PARAMETERS = [1, 3, 4, 5, 7];

function parametricCurve(profile: DataView, at: number): Curve | undefined {
  const kind = profile.getUint16(at + 8);
  const count = PARAMETERS[kind];
  if (count === undefined) return undefined;
  const [g = 1, a = 1, b = 0, c = 0, d = 0, e = 0, f = 0] = Array.from(
    { length: count },
    (_, i) => profile.getInt32(at + 12 + i * 4) / 65536,
  );
  switch (kind) {
    case 0:
      return (x) => x ** g;
    case 1:
      return (x) => (x >= -b / a ? (a * x + b) ** g : 0);
    case 2:
      return (x) => (x >= -b / a ? (a * x + b) ** g + c : c);
    default:
      return (x) => (x >= d ? (a * x + b) ** g + e : c * x + f);
  }
}

function name(profile: DataView, at: number): string {
  return String.fromCharCode(
    ...[0, 1, 2, 3].map((i) => profile.getUint8(at + i)),
  );
}
