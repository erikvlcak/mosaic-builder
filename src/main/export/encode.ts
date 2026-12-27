import { once } from "node:events";
import { createWriteStream } from "node:fs";
import type { Writable } from "node:stream";
import { finished } from "node:stream/promises";
import { crc32, createDeflate } from "node:zlib";
import sharp from "sharp";
import { PDF_DPI, PIXEL_DPI } from "../../renderer/model/export-size";
import type { FigureFile } from "./figure-file";

/** Called with the share that is done, 0–1. */
export type OnProgress = (done: number) => void;

const POINTS_PER_INCH = 72;
const INCHES_PER_METRE = 1 / 0.0254;
/** Acrobat opens no longer page side unless the page has a larger unit. */
const MAX_PAGE_POINTS = 14_400;
/** The default, 6, took 2.5 times as long for files 3 % smaller. */
const DEFLATE_LEVEL = 1;
const PNG_SIGNATURE = Buffer.from("\x89PNG\r\n\x1a\n", "latin1");

export async function encodePng(
  figure: FigureFile,
  outPath: string,
  onProgress: OnProgress,
): Promise<void> {
  await writing(outPath, async (out) => {
    const header = Buffer.alloc(13);
    header.writeUInt32BE(figure.width, 0);
    header.writeUInt32BE(figure.height, 4);
    header[8] = figure.depth;
    header[9] = 2; // RGB
    await send(out, PNG_SIGNATURE);
    await send(out, pngChunk("IHDR", header));
    const resolution = Buffer.alloc(9);
    const perMetre = Math.round(PIXEL_DPI * INCHES_PER_METRE);
    resolution.writeUInt32BE(perMetre, 0);
    resolution.writeUInt32BE(perMetre, 4);
    resolution[8] = 1; // The unit is a metre
    await send(out, pngChunk("pHYs", resolution));
    await compressRows(figure, onProgress, (data) =>
      send(out, pngChunk("IDAT", data)),
    );
    await send(out, pngChunk("IEND", Buffer.alloc(0)));
  });
}

function pngChunk(type: string, data: Buffer): Buffer {
  const chunk = Buffer.alloc(data.length + 12);
  chunk.writeUInt32BE(data.length, 0);
  chunk.write(type, 4, "latin1");
  data.copy(chunk, 8);
  const checked = chunk.subarray(4, 8 + data.length);
  chunk.writeUInt32BE(crc32(checked), 8 + data.length);
  return chunk;
}

/**
 * A one-page PDF around the figure. Its image data is what a PNG would hold,
 * written as it is compressed, so the figure never has to fit in memory
 * (large images, design D22).
 */
export async function encodePdf(
  figure: FigureFile,
  outPath: string,
  onProgress: OnProgress,
): Promise<void> {
  await writing(outPath, async (out) => {
    const { width, height } = figure;
    const offsets: number[] = [];
    let at = 0;
    const add = async (data: string | Buffer) => {
      const bytes =
        typeof data === "string" ? Buffer.from(data, "latin1") : data;
      at += bytes.length;
      await send(out, bytes);
    };
    const startObject = async (id: number, body: string) => {
      offsets[id] = at;
      await add(`${id} 0 obj\n${body}\n`);
    };

    const page = pdfPage(width, height);
    const drawing = `q ${page.width} 0 0 ${page.height} 0 0 cm /Im0 Do Q`;
    // The second line marks the file as binary for programs that ask.
    await add("%PDF-1.6\n%\xe2\xe3\xcf\xd3\n");
    await startObject(1, "<< /Type /Catalog /Pages 2 0 R >>\nendobj");
    await startObject(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj");
    await startObject(
      3,
      `<< /Type /Page /Parent 2 0 R /UserUnit ${page.unit} ` +
        `/MediaBox [0 0 ${page.width} ${page.height}] ` +
        `/Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>\nendobj`,
    );
    await startObject(
      4,
      `<< /Length ${drawing.length} >>\nstream\n${drawing}\nendstream\nendobj`,
    );
    await startObject(
      5,
      `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent ${figure.depth} ` +
        `/Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 3 ` +
        `/BitsPerComponent ${figure.depth} /Columns ${width} >> ` +
        // Only known once the image is written.
        `/Length 6 0 R >>\nstream`,
    );
    const imageAt = at;
    await compressRows(figure, onProgress, add);
    const imageBytes = at - imageAt;
    await add("\nendstream\nendobj\n");
    await startObject(6, `${imageBytes}\nendobj`);

    const tableAt = at;
    const entries = offsets
      .slice(1)
      .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`);
    await add(
      `xref\n0 ${offsets.length}\n0000000000 65535 f \n${entries.join("")}` +
        `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\n` +
        `startxref\n${tableAt}\n%%EOF\n`,
    );
  });
}

function pdfPage(widthPx: number, heightPx: number) {
  const width = (widthPx / PDF_DPI) * POINTS_PER_INCH;
  const height = (heightPx / PDF_DPI) * POINTS_PER_INCH;
  const unit = Math.max(
    1,
    Math.ceil(Math.max(width, height) / MAX_PAGE_POINTS),
  );
  return {
    unit,
    width: Number((width / unit).toFixed(3)),
    height: Number((height / unit).toFixed(3)),
  };
}

/** `quality` is 1–100. sharp doesn't say how far it is. */
export async function encodeJpeg(
  figure: FigureFile,
  outPath: string,
  quality: number,
): Promise<void> {
  await sharp(figure.filePath, { limitInputPixels: false })
    .jpeg({
      quality,
      // Coloured letters and bars keep sharp edges at the best quality.
      chromaSubsampling: quality === 100 ? "4:4:4" : "4:2:0",
      // The optimal coding takes a second pass over the whole image, which
      // held 1.7 GB for 268 megapixels; without it, 0.12 GB.
      optimiseCoding: false,
    })
    .withDensity(PIXEL_DPI)
    .toFile(outPath);
}

/**
 * Compresses the pixels the way PNG and PDF both store them: each row is
 * preceded by how it was filtered, and holds the differences to the pixel on
 * its left, which compress better than the values.
 */
async function compressRows(
  figure: FigureFile,
  onProgress: OnProgress,
  onData: (data: Buffer) => Promise<void>,
): Promise<void> {
  const deflate = createDeflate({
    level: DEFLATE_LEVEL,
    chunkSize: 1 << 18,
  });
  const feed = async () => {
    for (let y = 0; y < figure.height; y += figure.blockRows) {
      const rows = Math.min(figure.blockRows, figure.height - y);
      await send(deflate, filteredRows(figure, y, rows));
      onProgress((y + rows) / figure.height);
    }
    deflate.end();
  };
  const drain = async () => {
    for await (const data of deflate) await onData(data as Buffer);
  };
  await Promise.all([feed(), drain()]);
}

function filteredRows(figure: FigureFile, y: number, rows: number): Buffer {
  const { rowBytes, bytesPerPixel } = figure;
  const samples = figure.readRows(y, rows);
  const from = Buffer.from(
    samples.buffer,
    samples.byteOffset,
    samples.byteLength,
  );
  // Both formats store the high byte first.
  if (figure.depth === 16) from.swap16();
  const out = Buffer.allocUnsafe((rowBytes + 1) * rows);
  for (let row = 0; row < rows; row++) {
    const start = row * rowBytes;
    const to = row * (rowBytes + 1);
    out[to] = 1; // Filter type "Sub"
    // The first pixel has none to its left. Apart from the loop, which runs
    // for every byte of the figure and is faster without the check.
    from.copy(out, to + 1, start, start + bytesPerPixel);
    for (let i = bytesPerPixel; i < rowBytes; i++) {
      out[to + 1 + i] = from[start + i]! - from[start + i - bytesPerPixel]!;
    }
  }
  return out;
}

/** Waits when the receiver can't keep up, so that nothing piles up in memory. */
async function send(out: Writable, data: Buffer): Promise<void> {
  if (!out.write(data)) await once(out, "drain");
}

async function writing(
  outPath: string,
  work: (out: Writable) => Promise<void>,
): Promise<void> {
  const out = createWriteStream(outPath);
  const done = finished(out);
  await Promise.all([
    work(out).then(
      () => out.end(),
      (err: unknown) => {
        out.destroy();
        throw err;
      },
    ),
    done,
  ]);
}
