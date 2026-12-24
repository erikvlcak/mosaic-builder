import {
  fullExportSize,
  limitedExportSize,
  tiffBytes,
  type ExportDepth,
  type ExportSize,
} from "../model/export-size";
import { MAX_FILE_BYTES } from "../model/file-size";
import type { ImagePoolItem } from "../model/pool";
import type { FigureCanvas } from "../model/types";

/** What the Export menu asks for. Kept per tab, and not in the project. */
export interface ExportSettings {
  /** 0–1 */
  jpegQuality: number;
  /** For PNG and TIFF. */
  depth: ExportDepth;
  fullTiff: boolean;
}

export const DEFAULT_EXPORT_SETTINGS: ExportSettings = {
  jpegQuality: 0.92,
  depth: 8,
  fullTiff: false,
};

/** What the settings come to for a figure, for the menu and the export alike. */
export interface ExportOptions {
  /** Without the size limit (large images, design D11). */
  full: ExportSize;
  limited: ExportSize;
  isLimited: boolean;
  can16Bit: boolean;
  depth: ExportDepth;
  fullTiffBytes: number;
  canFullTiff: boolean;
  tiff: ExportSize;
}

export function exportOptions(
  { widthPx, heightPx }: Pick<FigureCanvas, "widthPx" | "heightPx">,
  placed: readonly ImagePoolItem[],
  fullScale: number,
  settings: ExportSettings,
): ExportOptions {
  const full = fullExportSize(widthPx, heightPx, fullScale);
  const limited = limitedExportSize(widthPx, heightPx, fullScale);
  const isLimited = limited.scale < full.scale;
  const can16Bit = placed.some((item) => item.bitDepth === 16);
  // The setting stays, for when a 16-bit image is placed again.
  const depth = can16Bit ? settings.depth : 8;
  const fullTiffBytes = tiffBytes(full, depth);
  const canFullTiff = fullTiffBytes <= MAX_FILE_BYTES;
  return {
    full,
    limited,
    isLimited,
    can16Bit,
    depth,
    fullTiffBytes,
    canFullTiff,
    tiff: settings.fullTiff && canFullTiff ? full : limited,
  };
}

/** "18,903 × 14,177 px" */
export function pixelLabel({
  width,
  height,
}: Pick<ExportSize, "width" | "height">): string {
  return `${width.toLocaleString("en-US")} × ${height.toLocaleString("en-US")} px`;
}
