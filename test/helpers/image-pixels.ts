import sharp, { type OutputInfo } from "sharp";

export interface Pixels {
  width: number;
  height: number;
  channels: number;
  /** One value per channel, in the file's own bit depth. */
  at: (x: number, y: number) => number[];
}

/** An image file as sharp decodes it, without cutting 16 bits down to 8. */
export async function pixelsOf(file: string | Uint8Array): Promise<Pixels> {
  const image = sharp(file, { limitInputPixels: false });
  const { depth } = await image.metadata();
  const raw =
    depth === "ushort"
      ? image.toColourspace("rgb16").raw({ depth: "ushort" })
      : image.toColourspace("srgb").raw();
  // sharp's types name a generic Buffer that this @types/node lacks, so
  // without the cast the pixels have no type.
  const { data: bytes, info } = (await raw.toBuffer({
    resolveWithObject: true,
  })) as { data: Buffer; info: OutputInfo };
  const values =
    depth === "ushort"
      ? new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2)
      : bytes;
  const { width, height, channels } = info;
  return {
    width,
    height,
    channels,
    at: (x, y) => {
      const from = (y * width + x) * channels;
      return [...values.subarray(from, from + channels)];
    },
  };
}
