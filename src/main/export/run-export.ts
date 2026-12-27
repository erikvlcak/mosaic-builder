import { existsSync, statfsSync } from "node:fs";
import path from "node:path";
import type { ExportLayout } from "../../preload/api";
import { ImageRefusedError } from "../images/refused";
import { messageOf } from "../../renderer/model/message-of";
import { encodeJpeg, encodePdf, encodePng } from "./encode";
import type { ExportCommand, ExportJob, ExportReport } from "./export-protocol";
import { FigureFile } from "./figure-file";
import { paintPicture } from "./paint-picture";
import { DISK_FULL, FOLDER_GONE, isDiskFull } from "./write-problems";

/** The part of an export spent on the panels, the rest being the encoding. */
const PAINTING_SHARE = { tiff: 1, jpeg: 0.8, png: 0.5, pdf: 0.5 } as const;
/** With less than this free, a disk is what an export failed on. */
const FULL_DISK_BYTES = 1 << 24;

/**
 * What the export process does with main's commands. They are taken one at a
 * time, so an overlay that arrives early waits until the panels under it are
 * painted.
 */
export function createExportRun(
  report: (r: ExportReport) => void,
): (command: ExportCommand) => Promise<void> {
  let queue: Promise<void> = Promise.resolve();
  let job: ExportJob | undefined;
  let figure: FigureFile | undefined;

  async function carryOut(command: ExportCommand): Promise<void> {
    if (command.kind === "start") {
      job = command.job;
      figure = new FigureFile(figurePath(job), {
        width: job.layout.width,
        height: job.layout.height,
        depth: job.depth,
        base: job.layout.base,
      });
      await paintAll(figure, job, report);
      return;
    }
    if (figure === undefined || job === undefined) {
      throw new Error("the export was not started");
    }
    if (command.kind === "overlay") {
      figure.blend(command.overlay);
      return;
    }
    await encode(figure, job, report);
    figure.close();
  }

  return (command) => {
    queue = queue.then(async () => {
      try {
        await carryOut(command);
        report({ kind: "done" });
      } catch (err) {
        console.error("The export failed:", err);
        report({ kind: "failed", message: failureMessage(err, job) });
      }
    });
    return queue;
  };
}

/** A TIFF export is the working file itself. */
function figurePath(job: ExportJob): string {
  return job.format === "tiff"
    ? job.outPath
    : path.join(job.scratchDir, "figure.tif");
}

async function paintAll(
  figure: FigureFile,
  { format, layout, scratchDir }: ExportJob,
  report: (r: ExportReport) => void,
): Promise<void> {
  const total = layout.panels.reduce((sum, p) => sum + pictureArea(p), 0);
  let painted = 0;
  for (const panel of layout.panels) {
    if (panel.kind === "fill") {
      figure.fillRect(panel.clip, panel.color);
      continue;
    }
    try {
      await paintPicture(figure, panel, path.join(scratchDir, "part.tif"));
    } catch (err) {
      if (!(err instanceof ImageRefusedError)) throw err;
      const name = path.basename(panel.filePath);
      throw new Error(`${name} could not be opened: ${err.reason}`);
    }
    painted += pictureArea(panel);
    // Panels wholly off the figure have no area, and may be all there are.
    const done = total === 0 ? 1 : painted / total;
    report({ kind: "progress", share: done * PAINTING_SHARE[format] });
  }
}

/** Fills take next to no time, so they don't count as progress. */
function pictureArea({ kind, clip }: ExportLayout["panels"][number]): number {
  return kind === "picture" ? clip.width * clip.height : 0;
}

async function encode(
  figure: FigureFile,
  { format, outPath, quality }: ExportJob,
  report: (r: ExportReport) => void,
): Promise<void> {
  const before = PAINTING_SHARE[format];
  const onProgress = (done: number) =>
    report({ kind: "progress", share: before + done * (1 - before) });
  switch (format) {
    case "png":
      return encodePng(figure, outPath, onProgress);
    case "pdf":
      return encodePdf(figure, outPath, onProgress);
    case "jpeg":
      await encodeJpeg(figure, outPath, quality);
      onProgress(1);
      return;
    case "tiff":
      return;
  }
}

/**
 * sharp doesn't always say that a disk is full, and its error would put the
 * blame on the image it was reading.
 */
function failureMessage(err: unknown, job: ExportJob | undefined): string {
  const folders =
    job === undefined ? [] : [job.scratchDir, path.dirname(job.outPath)];
  if (isDiskFull(err) || folders.some(isFull)) return DISK_FULL;
  // The system would name a working file that the user never made.
  if (!folders.every((folder) => existsSync(folder))) return FOLDER_GONE;
  return messageOf(err);
}

function isFull(folder: string): boolean {
  try {
    const { bavail, bsize } = statfsSync(folder);
    return bavail * bsize < FULL_DISK_BYTES;
  } catch {
    return false;
  }
}
