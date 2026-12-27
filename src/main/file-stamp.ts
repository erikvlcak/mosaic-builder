import { createHash } from "node:crypto";
import { open } from "node:fs/promises";
import type { FileStamp } from "../preload/api";

const PIECES = 16;
const PIECE_BYTES = 4096;

/**
 * Size and time alone don't tell two files apart: a zip archive keeps whole
 * seconds, a rename keeps the time, and uncompressed images of one size have as
 * many bytes.
 */
export async function fileStamp(filePath: string): Promise<FileStamp> {
  const file = await open(filePath, "r");
  try {
    const { size, mtimeMs } = await file.stat();
    const hash = createHash("sha256");
    for (const { at, length } of piecesOf(size)) {
      const piece = new Uint8Array(length);
      const { bytesRead } = await file.read(piece, 0, length, at);
      hash.update(piece.subarray(0, bytesRead));
    }
    return { bytes: size, mtimeMs, sample: hash.digest("base64") };
  } finally {
    await file.close();
  }
}

/** Evenly spread, with the first and the last bytes. */
function piecesOf(size: number): { at: number; length: number }[] {
  if (size <= PIECES * PIECE_BYTES) return [{ at: 0, length: size }];
  return Array.from({ length: PIECES }, (_, i) => ({
    at: Math.floor(((size - PIECE_BYTES) * i) / (PIECES - 1)),
    length: PIECE_BYTES,
  }));
}
