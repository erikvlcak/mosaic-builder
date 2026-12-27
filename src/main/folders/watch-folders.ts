import { watch as fsWatch } from "node:fs";
import { pathKey } from "../../renderer/model/paths";

/** A burst of changes is over when nothing has changed for this long. */
const QUIET_MS = 200;
/** A large file can take minutes to write, and must not hold a report back. */
const LONGEST_WAIT_MS = 1000;

interface Watcher {
  on(event: "error", handler: () => void): unknown;
  close(): void;
}

/** Throws when the folder can't be watched, as `fs.watch` does. */
type WatchFolder = (folder: string, onChange: () => void) => Watcher;

/** Not recursive: each folder on screen is watched by itself. */
const watchOnDisk: WatchFolder = (folder, onChange) =>
  fsWatch(folder, { persistent: false }, onChange);

export interface FolderWatches {
  /** Replaces the whole set. Tries those that failed before once more. */
  set(folders: readonly string[]): void;
  /** Resolves once the folder is watched, or can't be. */
  ready(folder: string): Promise<void>;
  close(): void;
}

/**
 * Tells `send` which folder has changed (file tree, design D7). A folder that
 * is missing, or whose watcher fails, counts as changed: listing it again is
 * what shows the user why.
 *
 * `answers` rejects for a folder whose drive doesn't. It is asked first, because
 * `fs.watch` opens the folder on the main thread, and would stop the app.
 */
export function createFolderWatches(
  send: (folder: string) => void,
  watch: WatchFolder = watchOnDisk,
  answers?: (folder: string) => Promise<unknown>,
): FolderWatches {
  /**
   * By `pathKey`, as the other two are, in the spelling that was asked for
   * last. A key is only for comparing, never for the disk or the page.
   */
  let wanted = new Map<string, string>();
  /** Null for a folder that couldn't be watched. */
  const watchers = new Map<string, Watcher | null>();
  const pending = new Map<string, Promise<void>>();
  const bursts = new Map<string, { since: number; timer: NodeJS.Timeout }>();

  function report(key: string): void {
    const now = Date.now();
    const burst = bursts.get(key);
    clearTimeout(burst?.timer);
    const since = burst?.since ?? now;
    const timer = setTimeout(
      () => {
        bursts.delete(key);
        const folder = wanted.get(key);
        if (folder !== undefined) send(folder);
      },
      Math.min(QUIET_MS, since + LONGEST_WAIT_MS - now),
    );
    bursts.set(key, { since, timer });
  }

  async function startOnceItAnswers(
    key: string,
    folder: string,
    answer: Promise<unknown>,
  ): Promise<void> {
    const isSilent = await answer.then(
      () => false,
      () => true,
    );
    pending.delete(key);
    if (!wanted.has(key)) return;
    if (!isSilent) {
      start(key, folder);
      return;
    }
    const failedBefore = watchers.has(key);
    watchers.set(key, null);
    if (!failedBefore) report(key);
  }

  function start(key: string, folder: string): void {
    // Reported only when this changes: the renderer may answer a report by
    // sending the set again, and a missing folder would go round for ever.
    const failedBefore = watchers.has(key);
    try {
      const watcher = watch(folder, () => report(key));
      watcher.on("error", () => {
        watcher.close();
        watchers.set(key, null);
        report(key);
      });
      watchers.set(key, watcher);
      if (failedBefore) report(key);
    } catch {
      watchers.set(key, null);
      if (!failedBefore) report(key);
    }
  }

  function stop(key: string): void {
    watchers.get(key)?.close();
    watchers.delete(key);
    clearTimeout(bursts.get(key)?.timer);
    bursts.delete(key);
  }

  function set(folders: readonly string[]): void {
    wanted = new Map(folders.map((folder) => [pathKey(folder), folder]));
    for (const key of [...watchers.keys()]) {
      if (!wanted.has(key)) stop(key);
    }
    for (const [key, folder] of wanted) {
      if (watchers.get(key) || pending.has(key)) continue;
      if (answers === undefined) start(key, folder);
      else {
        pending.set(key, startOnceItAnswers(key, folder, answers(folder)));
      }
    }
  }

  return {
    set,
    ready: (folder) => pending.get(pathKey(folder)) ?? Promise.resolve(),
    close: () => set([]),
  };
}
