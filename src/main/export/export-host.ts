import type { ExportOverlay } from "../../preload/api";
import type { ExportCommand, ExportJob, ExportReport } from "./export-protocol";

/** The part of Electron's `UtilityProcess` used here; tests pass a fake. */
export interface ExportProcess {
  postMessage(c: ExportCommand): void;
  onMessage(cb: (r: ExportReport) => void): void;
  /** Called once it has started, which is after `fork` has returned. */
  onSpawn(cb: () => void): void;
  onExit(cb: () => void): void;
  /** False when it did nothing: not started yet, or gone already. */
  kill(): boolean;
}

/** Both questions reject with the reason once the export has failed. */
export interface RunningExport {
  /** Resolves once it is painted, which is when the next one may come. */
  addOverlay(overlay: ExportOverlay): Promise<void>;
  /** Resolves once the file is complete. */
  finish(): Promise<void>;
  /** Resolves once the process is gone and holds none of its files open. */
  stop(): Promise<void>;
}

const STOPPED = "the export stopped unexpectedly";

/**
 * Runs one export in a process of its own, because nothing else can stop
 * sharp in the middle of its work: to cancel is to end the process. That also
 * gives all its memory back, and lets working copies load meanwhile.
 */
export function runExportProcess(
  fork: () => ExportProcess,
  job: ExportJob,
  onProgress: (share: number) => void,
): RunningExport {
  const child = fork();
  const waiting: { resolve(): void; reject(err: Error): void }[] = [];
  let failure: Error | null = null;

  function fail(message: string): void {
    failure ??= new Error(message);
    for (const question of waiting.splice(0)) question.reject(failure);
  }

  const gone = new Promise<void>((resolve) => {
    child.onExit(() => {
      fail(STOPPED);
      resolve();
    });
  });
  child.onMessage((r) => {
    if (r.kind === "progress") onProgress(r.share);
    else if (r.kind === "done") waiting.shift()?.resolve();
    else fail(r.message);
  });

  function ask(command: ExportCommand): Promise<void> {
    if (failure !== null) return Promise.reject(failure);
    return new Promise((resolve, reject) => {
      waiting.push({ resolve, reject });
      child.postMessage(command);
    });
  }

  // A failure here reaches the caller with its next question.
  ask({ kind: "start", job }).catch(() => {});

  return {
    addOverlay: (overlay) => ask({ kind: "overlay", overlay }),
    finish: () => ask({ kind: "finish" }),
    stop: () => {
      if (!child.kill()) child.onSpawn(() => child.kill());
      return gone;
    },
  };
}
