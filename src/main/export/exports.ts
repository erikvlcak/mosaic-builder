import { randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import path from "node:path";
import type {
  ExportFormat,
  ExportOverlay,
  ExportRequest,
  ExportResult,
  StartExportResult,
} from "../../preload/api";
import type { PickPathResult } from "../dialogs";
import type { Disk } from "../disk/disk";
import { atMost, isSilent } from "../disk/silent";
import type { ProbeImage } from "../images/helper-host";
import { messageOf } from "../../renderer/model/message-of";
import { checkOriginals, type OriginalsCheck } from "./check-originals";
import {
  runExportProcess,
  type ExportProcess,
  type RunningExport,
} from "./export-host";
import type { Destination } from "../replace-file";

export const EXPORT_EXTENSIONS: Record<ExportFormat, readonly string[]> = {
  png: ["png"],
  jpeg: ["jpg", "jpeg"],
  tiff: ["tif", "tiff"],
  pdf: ["pdf"],
};

export interface ExportsDeps {
  fork: () => ExportProcess;
  probe: ProbeImage;
  /** Where the working files go, in a folder per export. */
  tempDir: string;
  disk: Disk;
}

/** For Cancel and Quit, when a drive or the export's process hangs. */
const CLEAN_UP_MS = 5_000;

export interface StartOptions {
  pickPath: () => Promise<PickPathResult>;
  onProgress: (exportId: string, share: number) => void;
}

export interface Exports {
  /** Whether quitting now would leave a partial file behind. */
  hasFiles(): boolean;
  start(request: ExportRequest, opts: StartOptions): Promise<StartExportResult>;
  /** False once the export has failed or was cancelled; `finish` says why. */
  addOverlay(exportId: string, overlay: ExportOverlay): Promise<boolean>;
  finish(exportId: string): Promise<ExportResult>;
  /** Without an id, whichever export runs. Resolves once its files are gone. */
  cancel(exportId?: string): Promise<void>;
}

interface Slot {
  /** The renderer's. */
  id: string;
  canceled: boolean;
  target: string;
  /** Where the finished file goes: `target`, or the file behind that link. */
  destination?: Destination;
  /** Beside the destination, so that renaming it is one step on the same disk. */
  partial?: string;
  scratchDir?: string;
  running?: RunningExport;
  /** Settles when the export runs, or has failed and is released. */
  starting?: Promise<StartExportResult>;
  /** Set by the first call to `release`. */
  released?: Promise<void>;
}

/** One export at a time for all tabs (large images, design D21). */
export function createExports({
  fork,
  probe,
  tempDir,
  disk,
}: ExportsDeps): Exports {
  let slot: Slot | null = null;

  async function cleanUp(s: Slot): Promise<void> {
    await s.running?.stop();
    for (const leftover of [s.partial, s.scratchDir]) {
      if (leftover === undefined) continue;
      await disk
        .remove(leftover)
        .catch((err: unknown) =>
          console.error("An export's file can't be removed:", err),
        );
    }
  }

  /** Frees the slot last: until then this export's files may be in use. */
  function release(s: Slot): Promise<void> {
    s.released ??= atMost(CLEAN_UP_MS, cleanUp(s)).then(() => {
      slot = null;
    });
    return s.released;
  }

  async function begin(
    s: Slot,
    request: ExportRequest,
    { pickPath, onProgress }: StartOptions,
  ): Promise<StartExportResult> {
    const { format, depth, quality, layout, originals } = request;
    const before = await checkOriginals(originals, probe);
    if (hasProblem(before))
      return { ok: false, reason: "originals", ...before };
    // The page can be gone by now, and the dialog would open for nobody.
    if (s.canceled) return { ok: false, reason: "canceled" };

    const picked = await pickPath();
    if (picked.canceled || picked.filePath === undefined) {
      return { ok: false, reason: "canceled" };
    }
    const allowed = EXPORT_EXTENSIONS[format].map((ext) => `.${ext}`);
    if (!allowed.includes(path.extname(picked.filePath).toLowerCase())) {
      const message = `the file name must end in ${allowed.join(" or ")}`;
      return { ok: false, reason: "failed", message };
    }
    // Now, because a file that can't be replaced would only show at the end.
    const destination = await disk
      .findDestination(picked.filePath)
      .catch((err: unknown) => {
        throw isSilent(err) ? err : irreplaceable(picked.filePath!);
      });
    // The dialog can stay open for as long as the user likes.
    const after = await checkOriginals(originals, probe);
    if (hasProblem(after)) return { ok: false, reason: "originals", ...after };
    // Quitting waits only once there are files, so none may be made after it.
    if (s.canceled) return { ok: false, reason: "canceled" };

    s.target = picked.filePath;
    s.destination = destination;
    const partial = `${destination.path}.${randomUUID()}.partial`;
    s.partial = partial;
    // Now, because a folder that can't be written to would otherwise only
    // show when everything else is done.
    await disk.writeNew(partial, "", destination.mode).catch((err: unknown) => {
      throw isSilent(err) ? err : new Error("the folder can't be written to");
    });
    s.scratchDir = await mkdtemp(path.join(tempDir, "mosaic-export-"));
    if (s.canceled) return { ok: false, reason: "canceled" };
    s.running = runExportProcess(
      fork,
      {
        format,
        depth,
        quality,
        layout,
        outPath: partial,
        scratchDir: s.scratchDir,
      },
      (share) => onProgress(s.id, share),
    );
    return { ok: true };
  }

  async function launch(
    s: Slot,
    request: ExportRequest,
    opts: StartOptions,
  ): Promise<StartExportResult> {
    let result: StartExportResult;
    try {
      result = await begin(s, request, opts);
    } catch (err) {
      result = { ok: false, reason: "failed", message: messageOf(err) };
    }
    if (result.ok) return result;
    await release(s);
    // Whatever else went wrong, nobody is left to be told.
    return s.canceled ? CANCELED : result;
  }

  async function complete(s: Slot): Promise<ExportResult> {
    const { partial, running, target, destination } = s;
    if (
      partial === undefined ||
      running === undefined ||
      destination === undefined
    ) {
      return CANCELED;
    }
    await running.finish();
    // The process may still hold the file open, and Windows then refuses to
    // rename it.
    await running.stop();
    const { bytes } = await disk.stat(partial);
    await disk.replaceFile(partial, destination).catch((err: unknown) => {
      throw isSilent(err) ? err : irreplaceable(target);
    });
    return { ok: true, filePath: target, bytesWritten: bytes };
  }

  return {
    hasFiles: () => slot?.partial !== undefined,

    async start(request, opts) {
      if (slot !== null) return { ok: false, reason: "busy" };
      const s: Slot = { id: request.exportId, canceled: false, target: "" };
      slot = s;
      s.starting = launch(s, request, opts);
      return s.starting;
    },

    async addOverlay(exportId, overlay) {
      if (slot?.id !== exportId || slot.canceled) return false;
      try {
        await slot.running?.addOverlay(overlay);
        return true;
      } catch {
        return false;
      }
    },

    async finish(exportId) {
      const s = slot;
      if (s?.id !== exportId || s.canceled) return CANCELED;
      let result: ExportResult;
      try {
        result = await complete(s);
      } catch (err) {
        result = s.canceled
          ? CANCELED
          : { ok: false, reason: "failed", message: messageOf(err) };
      }
      await release(s);
      return result;
    },

    async cancel(exportId) {
      if (slot === null || (exportId ?? slot.id) !== slot.id) return;
      slot.canceled = true;
      if (slot.running !== undefined) await release(slot);
      // `begin` sees the mark, and `launch` releases. Not waited for while the
      // save dialog is open: there are no files yet, and it can stay open.
      else if (slot.partial !== undefined) await slot.starting;
    },
  };
}

const CANCELED: ExportResult = { ok: false, reason: "canceled" };

function hasProblem({ missing, changed }: OriginalsCheck): boolean {
  return missing.length > 0 || changed.length > 0;
}

function irreplaceable(target: string): Error {
  return new Error(`${path.basename(target)} can't be replaced`);
}
