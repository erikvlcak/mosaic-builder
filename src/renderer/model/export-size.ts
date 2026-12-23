/** Larger figures are scaled down to this (large images, design D11). */
export const MAX_EXPORT_PX = 268_000_000;
/** JPEG can't hold a longer side, and one rule serves all four formats. */
export const MAX_EXPORT_SIDE_PX = 65_500;
/** "4 GB" as Finder counts it. A plain TIFF's offsets end at 4 GiB. */
export const MAX_TIFF_BYTES = 4_000_000_000;

export const TIFF_DPI = 300;
/** Makes a typical ~1200 px figure 7.5" wide, a journal's full column. */
export const PDF_DPI = 160;

export type ExportDepth = 8 | 16;

export interface ExportSize {
  width: number;
  height: number;
  /** Output px per figure px. */
  scale: number;
}

/** At `scale`, every placed original keeps its full resolution. */
export function fullExportSize(
  figureW: number,
  figureH: number,
  scale: number,
): ExportSize {
  return {
    width: Math.round(figureW * scale),
    height: Math.round(figureH * scale),
    scale,
  };
}

/** The full size when it is within the limits, else the largest one that is. */
export function limitedExportSize(
  figureW: number,
  figureH: number,
  fullScale: number,
): ExportSize {
  const full = fullExportSize(figureW, figureH, fullScale);
  if (
    full.width * full.height <= MAX_EXPORT_PX &&
    Math.max(full.width, full.height) <= MAX_EXPORT_SIDE_PX
  ) {
    return full;
  }
  const scale = Math.min(
    Math.sqrt(MAX_EXPORT_PX / (figureW * figureH)),
    MAX_EXPORT_SIDE_PX / Math.max(figureW, figureH),
  );
  // Rounding up could step over the limit again.
  return {
    width: Math.floor(figureW * scale),
    height: Math.floor(figureH * scale),
    scale,
  };
}

/** An uncompressed TIFF's pixels; its tags add less than 0.1 MB. */
export function tiffBytes(
  size: Pick<ExportSize, "width" | "height">,
  depth: ExportDepth,
): number {
  return size.width * size.height * 3 * (depth / 8);
}
