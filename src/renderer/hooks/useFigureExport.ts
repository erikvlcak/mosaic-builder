import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  ChangedOriginal,
  ExportFormat,
  ExportOriginal,
  FileStamp,
  OriginalsProblem,
} from "../../preload/api";
import { basename } from "../basename";
import {
  exportOptions,
  pixelLabel,
  type ExportOptions,
  type ExportSettings,
} from "../export/export-options";
import { sendOverlay } from "../export/overlay-tiles";
import { changedOnDisk } from "../image/changed-on-disk";
import { oneMessage } from "../image/picked-files";
import type { ImageLoadStatus } from "../image/working-copy-store";
import { barsTooLong, hitFigureOf } from "../interaction/figure-hit";
import { placedPoolImages } from "../model/canvas-dims";
import { messageOf } from "../model/message-of";
import { whatChanged, withFile } from "../model/original-file";
import type { ImagePoolItem } from "../model/pool";
import type { Figure } from "../model/types";
import { exportLayout } from "../render/export-layout";
import { computeExportScale } from "../render/export-scale";
import { barLabel } from "../render/scalebar";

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
  settings: ExportSettings;
  imageStatus: ReadonlyMap<string, ImageLoadStatus>;
  stamps: ReadonlyMap<string, FileStamp>;
  pushToast: PushToast;
  /** Placed images whose file is gone. */
  onMissing: (images: readonly ImagePoolItem[]) => void;
  /** Placed images whose file is not the one the editor shows. */
  onChanged: (changed: readonly ChangedOriginal[]) => void;
  /** The files of all tabs' images. */
  picturesInUse: () => string[];
  /** Its name is suggested for the exported file. */
  projectPath: string | null;
}

export interface FigureExport {
  options: ExportOptions;
  status: ExportStatus;
  run: (format: ExportFormat) => Promise<void>;
  cancel: () => void;
}

const FORMATS: Record<ExportFormat, { label: string; extension: string }> = {
  png: { label: "PNG", extension: "png" },
  jpeg: { label: "JPEG", extension: "jpg" },
  tiff: { label: "TIFF", extension: "tif" },
  pdf: { label: "PDF", extension: "pdf" },
};

const UNSAVED_NAME = "mosaic-figure";

const BUSY = "Another export is still running.";

interface Run {
  exportId: string;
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
  settings,
  imageStatus,
  stamps,
  pushToast,
  onMissing,
  onChanged,
  picturesInUse,
  projectPath,
}: Params): FigureExport {
  const [status, setStatus] = useState<ExportStatus>({ kind: "idle" });
  const runRef = useRef<Run | null>(null);
  const { widthPx, heightPx } = figure.canvas;
  const { rows, cols, gutterPx, outerGutter = true } = figure.grid;

  // Placed images only — an unplaced image adds no pixels to the export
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
        computeExportScale(
          figure.panels.filter((p) => p.kind === "image"),
          pool,
          { rows, cols, gutterPx, outerGutter },
          { widthPx, heightPx },
        ),
        settings,
      ),
    [
      figure.panels,
      pool,
      placed,
      rows,
      cols,
      gutterPx,
      outerGutter,
      widthPx,
      heightPx,
      settings,
    ],
  );

  const cancel = useCallback((): void => {
    const run = runRef.current;
    if (run === null) return;
    run.canceled = true;
    window.api.cancelExport(run.exportId);
  }, []);
  // Closing the tab cancels its export (large images, design D21).
  useEffect(() => cancel, [cancel]);

  const fail = (format: ExportFormat, message: string): void => {
    pushToast({
      kind: "error",
      message: `${FORMATS[format].label} export failed: ${message}`,
    });
  };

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
          if (item === undefined) return [];
          return stamps.has(item.id)
            ? [changedSentence(item, c)]
            : [readableSentence(item, c)];
        }),
      ),
    });
    onChanged(changed);
  };

  const stopForOriginals = ({ missing, changed }: OriginalsProblem): void => {
    if (changed.length > 0) stopForChanged(changed);
    if (missing.length > 0) {
      stopForMissing(placed.filter((item) => missing.includes(item.id)));
    }
  };

  /** The placed images' files, or null after saying what is still loading. */
  const readyOriginals = (): ExportOriginal[] | null => {
    const originals: ExportOriginal[] = [];
    for (const { id, filename, filePath, mime, width, height } of placed) {
      const status = imageStatus.get(id);
      // One without a picture goes along: main looks at its file, which can be
      // there or readable again.
      const hasFailed = status === "missing" || status === "unreadable";
      const stamp = hasFailed ? null : stamps.get(id);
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
    const names = uncheckedScales(figure, pool);
    if (names.length > 0 && !(await window.api.confirmScales(names))) return;
    if (run.canceled) return;
    const { label, extension } = FORMATS[format];
    const name =
      projectPath === null
        ? UNSAVED_NAME
        : basename(projectPath).replace(/\.mosaic$/i, "");
    const size = format === "tiff" ? options.tiff : options.limited;
    const { exportId } = run;
    const started = await window.api.startExport({
      exportId,
      format,
      depth: format === "tiff" || format === "png" ? options.depth : 8,
      quality: Math.round(settings.jpegQuality * 100),
      layout: exportLayout(figure, pool, size),
      originals,
      picturesInUse: picturesInUse(),
      defaultName: `${name}.${extension}`,
    });
    if (!started.ok) {
      if (started.reason === "busy") {
        pushToast({ kind: "info", message: BUSY });
      } else if (started.reason === "failed") {
        fail(format, started.message);
      } else if (started.reason === "originals") {
        stopForOriginals(started);
      }
      return;
    }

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
    } else if (result.reason === "failed") {
      fail(format, result.message);
    } else if (result.reason === "originals") {
      stopForOriginals(result);
    }
  };

  const run = async (format: ExportFormat): Promise<void> => {
    if (runRef.current !== null) {
      pushToast({ kind: "info", message: BUSY });
      return;
    }
    const originals = readyOriginals();
    if (originals === null) return;
    const tooLong = tooLongSentences(figure, pool);
    if (tooLong.length > 0) {
      pushToast({ kind: "error", message: oneMessage(tooLong) });
      return;
    }
    const { label } = FORMATS[format];
    const current: Run = { exportId: crypto.randomUUID(), canceled: false };
    runRef.current = current;
    setStatus({ kind: "exporting", format: label, share: null });
    const unsubscribe = window.api.onExportProgress(({ exportId, share }) => {
      if (exportId !== current.exportId) return;
      setStatus({ kind: "exporting", format: label, share });
    });
    try {
      await exportFigure(current, format, originals);
    } catch (err) {
      window.api.cancelExport(current.exportId);
      fail(format, messageOf(err));
    } finally {
      unsubscribe();
      runRef.current = null;
      setStatus({ kind: "idle" });
    }
  };

  return { options, status, run, cancel };
}

function changedSentence(
  item: ImagePoolItem,
  { header }: ChangedOriginal,
): string {
  const changed = changedOnDisk(item.filename);
  if (header === null) return `${changed} and can't be read any more.`;
  const { filePath, mime } = item;
  return [
    `${changed}. It has been reloaded. Check the figure, then export again.`,
    ...whatChanged(item, withFile(item, { ...header, filePath, mime })),
  ].join(" ");
}

/** For an image that the editor has no picture of. */
function readableSentence(
  item: ImagePoolItem,
  { header }: ChangedOriginal,
): string {
  const { filename, filePath, mime } = item;
  if (header === null) return `Export stopped: ${filename} can't be read.`;
  return [
    `${filename} can be read again and has been loaded. Check the figure, then export again.`,
    ...whatChanged(item, withFile(item, { ...header, filePath, mime })),
  ].join(" ");
}

/** What to say about each scale bar that is longer than its picture. */
function tooLongSentences(
  figure: Figure,
  pool: Map<string, ImagePoolItem>,
): string[] {
  const { annotations, globalStyle } = figure;
  return barsTooLong(hitFigureOf(figure, pool)).map(({ bar, image }) => {
    const letter = annotations.find(
      (a) => a.kind === "letter" && a.panelId === bar.panelId,
    );
    const name =
      globalStyle.letters.enabled && letter?.kind === "letter" && letter.text
        ? `panel ${letter.text} (${image.filename})`
        : image.filename;
    return `Export stopped: the scale bar of ${barLabel(bar)} on ${name} is longer than the picture. Shorten it, then export again.`;
  });
}

/** The images with a scale bar whose typed scale may not fit their file. */
function uncheckedScales(
  { annotations, panels }: Figure,
  pool: ReadonlyMap<string, ImagePoolItem>,
): string[] {
  const measured = new Set(
    annotations.flatMap((a) =>
      a.kind === "scalebar" && a.lengthUnit !== "px" ? [a.panelId] : [],
    ),
  );
  const names = panels.flatMap((p) => {
    if (p.kind !== "image" || !measured.has(p.panelId!)) return [];
    const item = pool.get(p.imageId);
    return item?.calibration?.needsCheck === true ? [item.filename] : [];
  });
  return [...new Set(names)];
}
