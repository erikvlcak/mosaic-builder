import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  ChangedOriginal,
  ExportFormat,
  ExportOriginal,
  FileStamp,
} from "../../preload/api";
import { basename } from "../basename";
import {
  exportOptions,
  pixelLabel,
  type ExportOptions,
  type ExportSettings,
} from "../export/export-options";
import { sendOverlay } from "../export/overlay-tiles";
import { oneMessage } from "../image/picked-files";
import type { ImageLoadStatus } from "../image/working-copy-store";
import { placedPoolImages } from "../model/canvas-dims";
import type { ImagePoolItem } from "../model/pool";
import type { Figure } from "../model/types";
import { exportLayout } from "../render/export-layout";
import { computeExportScale } from "../render/export-scale";

export type ExportStatus =
  | { kind: "idle" }
  /** `share` is 0–1, and null until there is a file to write to. */
  | { kind: "exporting"; format: string; share: number | null };

export type PushToast = (t: {
  kind: "success" | "error" | "info";
  message: string;
}) => void;

interface Params {
  figure: Figure;
  pool: Map<string, ImagePoolItem>;
  poolList: readonly ImagePoolItem[];
  rows: number;
  cols: number;
  gutterPx: number;
  settings: ExportSettings;
  imageStatus: ReadonlyMap<string, ImageLoadStatus>;
  stamps: ReadonlyMap<string, FileStamp>;
  pushToast: PushToast;
  /** Placed images whose file is gone. */
  onMissing: (images: readonly ImagePoolItem[]) => void;
  /** Placed images whose file is not the one the editor shows. */
  onChanged: (changed: readonly ChangedOriginal[]) => void;
}

export interface FigureExport {
  options: ExportOptions;
  status: ExportStatus;
  run: (format: ExportFormat) => Promise<void>;
  cancel: () => void;
}

const FORMATS: Record<ExportFormat, { label: string; defaultName: string }> = {
  png: { label: "PNG", defaultName: "mosaic-figure.png" },
  jpeg: { label: "JPEG", defaultName: "mosaic-figure.jpg" },
  tiff: { label: "TIFF", defaultName: "mosaic-figure.tif" },
  pdf: { label: "PDF", defaultName: "mosaic-figure.pdf" },
};

const BUSY = "Another export is still running.";

interface Run {
  /** Null while main checks the originals and asks where to save. */
  exportId: string | null;
  canceled: boolean;
}

/**
 * Single home for the exports, so the toolbar menu AND the native menu-bar
 * Export items call the same code. Main paints the originals and writes the
 * file; this side says where they go and draws what is on top. Every outcome
 * is a toast, except a cancelled export, which is silent.
 */
export function useFigureExport({
  figure,
  pool,
  poolList,
  rows,
  cols,
  gutterPx,
  settings,
  imageStatus,
  stamps,
  pushToast,
  onMissing,
  onChanged,
}: Params): FigureExport {
  const [status, setStatus] = useState<ExportStatus>({ kind: "idle" });
  const runRef = useRef<Run | null>(null);
  const { widthPx, heightPx } = figure.canvas;

  // Placed images only — an unplaced tray image adds no pixels to the export
  // and must not inflate its resolution.
  const placed = useMemo(
    () =>
      placedPoolImages(
        poolList,
        new Set(
          figure.panels.flatMap((p) => (p.kind === "image" ? [p.imageId] : [])),
        ),
      ),
    [poolList, figure.panels],
  );

  const options = useMemo(
    () =>
      exportOptions(
        { widthPx, heightPx },
        placed,
        computeExportScale(placed, rows, cols, gutterPx, widthPx, heightPx),
        settings,
      ),
    [placed, rows, cols, gutterPx, widthPx, heightPx, settings],
  );

  const cancel = useCallback((): void => {
    const run = runRef.current;
    if (run === null) return;
    run.canceled = true;
    if (run.exportId !== null) window.api.cancelExport(run.exportId);
  }, []);
  // Closing the tab cancels its export (large images, design D21).
  useEffect(() => cancel, [cancel]);

  const stopForMissing = (images: readonly ImagePoolItem[]): void => {
    pushToast({
      kind: "error",
      message: oneMessage(
        images.map((item) => `Export stopped: ${item.filename} is missing.`),
      ),
    });
    onMissing(images);
  };

  const stopForChanged = (changed: readonly ChangedOriginal[]): void => {
    pushToast({
      kind: "error",
      message: oneMessage(
        changed.flatMap((c) => {
          const item = pool.get(c.imageId);
          return item === undefined ? [] : [changedSentence(item, c)];
        }),
      ),
    });
    onChanged(changed);
  };

  /** The placed images' files, or null after saying why they can't be used. */
  const readyOriginals = (): ExportOriginal[] | null => {
    const having = (s: ImageLoadStatus) =>
      placed.filter((item) => imageStatus.get(item.id) === s);
    const missing = having("missing");
    if (missing.length > 0) {
      stopForMissing(missing);
      return null;
    }
    const [unreadable] = having("unreadable");
    if (unreadable !== undefined) {
      pushToast({
        kind: "error",
        message: `Export stopped: ${unreadable.filename} can't be read.`,
      });
      return null;
    }
    const originals: ExportOriginal[] = [];
    for (const { id, filename, filePath, mime, width, height } of placed) {
      const stamp = stamps.get(id);
      if (stamp === undefined) {
        pushToast({ kind: "info", message: `${filename} is still loading.` });
        return null;
      }
      originals.push({ imageId: id, filePath, mime, width, height, stamp });
    }
    return originals;
  };

  const exportFigure = async (
    run: Run,
    format: ExportFormat,
    originals: ExportOriginal[],
  ): Promise<void> => {
    const { label, defaultName } = FORMATS[format];
    const fail = (message: string) =>
      pushToast({
        kind: "error",
        message: `${label} export failed: ${message}`,
      });
    const size = format === "tiff" ? options.tiff : options.limited;
    const started = await window.api.startExport({
      format,
      depth: format === "tiff" || format === "png" ? options.depth : 8,
      quality: Math.round(settings.jpegQuality * 100),
      layout: exportLayout(figure, pool, size),
      originals,
      defaultName,
    });
    if (!started.ok) {
      if (started.reason === "busy") {
        pushToast({ kind: "info", message: BUSY });
      } else if (started.reason === "failed") {
        fail(started.message);
      } else if (started.reason === "originals") {
        const { missing, changed } = started;
        if (changed.length > 0) stopForChanged(changed);
        if (missing.length > 0) {
          stopForMissing(placed.filter((item) => missing.includes(item.id)));
        }
      }
      return;
    }

    const { exportId } = started;
    run.exportId = exportId;
    // Cancelled while main still had no id to cancel.
    if (run.canceled) window.api.cancelExport(exportId);
    setStatus({ kind: "exporting", format: label, share: 0 });
    await sendOverlay(
      figure,
      pool,
      size,
      (overlay) => window.api.addExportOverlay(exportId, overlay),
      () => run.canceled,
    );
    const result = await window.api.finishExport(exportId);
    if (result.ok) {
      const scaledDown =
        size.scale < options.full.scale
          ? `, scaled down to ${pixelLabel(size)}.`
          : "";
      pushToast({
        kind: "success",
        message: `Saved ${basename(result.filePath)}${scaledDown}`,
      });
    } else if (result.reason !== "canceled") {
      fail(result.message ?? result.reason);
    }
  };

  const run = async (format: ExportFormat): Promise<void> => {
    if (runRef.current !== null) {
      pushToast({ kind: "info", message: BUSY });
      return;
    }
    const originals = readyOriginals();
    if (originals === null) return;
    const { label } = FORMATS[format];
    const current: Run = { exportId: null, canceled: false };
    runRef.current = current;
    setStatus({ kind: "exporting", format: label, share: null });
    const unsubscribe = window.api.onExportProgress(({ exportId, share }) => {
      if (exportId !== current.exportId) return;
      setStatus({ kind: "exporting", format: label, share });
    });
    try {
      await exportFigure(current, format, originals);
    } catch (err) {
      if (current.exportId !== null) window.api.cancelExport(current.exportId);
      const message = err instanceof Error ? err.message : String(err);
      pushToast({
        kind: "error",
        message: `${label} export failed: ${message}`,
      });
    } finally {
      unsubscribe();
      runRef.current = null;
      setStatus({ kind: "idle" });
    }
  };

  return { options, status, run, cancel };
}

function changedSentence(
  { filename, width, height }: ImagePoolItem,
  { header }: ChangedOriginal,
): string {
  const changed = `${filename} changed on disk since you added it`;
  if (header === null) return `${changed} and can't be read any more.`;
  const reloaded = `${changed}. It has been reloaded. Check the figure, then export again.`;
  return header.width === width && header.height === height
    ? reloaded
    : `${reloaded} Its size in pixels is different, so check the crop and scale bar.`;
}
