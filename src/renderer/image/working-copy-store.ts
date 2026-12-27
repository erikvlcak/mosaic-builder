import type { FileStamp, ImageHeader, ReadFailure } from "../../preload/api";
import type { OriginalFile } from "../model/original-file";
import type { ImageMime, ImagePoolItem } from "../model/pool";
import { sameValue } from "../model/same-value";

export type ImageLoadStatus = "loading" | "unreadable" | "missing";

/** `current` is 1-based. */
export interface LoadProgress {
  current: number;
  total: number;
}

export type LoadedCopy =
  | { ok: true; bitmap: ImageBitmap; header: ImageHeader }
  | ReadFailure;

/** An image is in `bitmaps` or in `status`, never in both. */
export interface WorkingCopySnapshot {
  bitmaps: Map<string, ImageBitmap>;
  status: ReadonlyMap<string, ImageLoadStatus>;
  /** Why the unreadable ones are: a phrase for a sentence with their name. */
  reasons: ReadonlyMap<string, string>;
  /**
   * The file each picture was read from. An image that loads again has a
   * picture and no stamp, because the picture may be out of date.
   */
  stamps: ReadonlyMap<string, FileStamp>;
  progress: LoadProgress | null;
}

export interface WorkingCopyStore {
  /**
   * Follows the pool: drops what left it, loads what it has no picture of, and
   * loads again what the pool describes from another state of the file.
   */
  sync: (pool: readonly ImagePoolItem[]) => void;
  /** Loads images again whose file may have changed under the same path. */
  reload: (imageIds: readonly string[]) => void;
  /**
   * Tries what failed once more: a file can become readable, or come back with
   * its drive, without anything telling. The images keep their marks meanwhile,
   * because this happens again and again.
   */
  retryFailed: () => void;
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => WorkingCopySnapshot;
  /** Only empties the store: StrictMode mounts again and syncs after it. */
  dispose: () => void;
}

interface Entry {
  readonly filePath: string;
  readonly mime: ImageMime;
  /** The file as the pool describes it. */
  wanted: FileStamp | undefined;
  /** Stays true while its load runs, until a result arrives. */
  waiting: boolean;
  bitmap: ImageBitmap | null;
  stamp: FileStamp | null;
  /** Of the last try, also while the next one waits. */
  failure: ReadFailure | null;
}

interface RunningLoad {
  readonly id: string;
  readonly filePath: string;
  readonly wanted: FileStamp | undefined;
  /** Asked to reload meanwhile: it may have read the file's old content. */
  outdated: boolean;
}

/**
 * `onRead` gets what each file held when its picture was made, before that
 * picture is in the snapshot: the scale has to change along with it.
 */
export function createWorkingCopyStore(
  load: (filePath: string, mime: ImageMime) => Promise<LoadedCopy>,
  onRead: (file: OriginalFile) => void = () => {},
): WorkingCopyStore {
  let entries = new Map<string, Entry>();
  let running: RunningLoad | null = null;
  let startedSinceIdle = 0;
  let replaced: ImageBitmap[] = [];
  let snapshot: WorkingCopySnapshot = {
    bitmaps: new Map(),
    status: new Map(),
    reasons: new Map(),
    stamps: new Map(),
    progress: null,
  };
  const listeners = new Set<() => void>();

  // A copy belongs to an id AND its file: ids survive a relink, so the id alone
  // would show the old file's picture (large images, design D19).
  function isServed(id: string, entry: Entry): boolean {
    return (
      running !== null &&
      !running.outdated &&
      running.id === id &&
      running.filePath === entry.filePath
    );
  }

  /** Whether a result was read before the file became what the pool has now. */
  function isOlder(copy: LoadedCopy, entry: Entry, load: RunningLoad): boolean {
    if (sameValue(entry.wanted, load.wanted)) return false;
    return !(copy.ok && sameValue(copy.header.stamp, entry.wanted));
  }

  function isRetry(entry: Entry): boolean {
    return entry.waiting && entry.failure !== null;
  }

  function askAgain(entry: Entry): void {
    entry.waiting = true;
    entry.stamp = null;
    entry.failure = null;
  }

  function retireBitmap(entry: Entry): void {
    if (entry.bitmap !== null) replaced.push(entry.bitmap);
    entry.bitmap = null;
  }

  function startNext(): boolean {
    if (running !== null) return false;
    for (const [id, entry] of entries) {
      if (!entry.waiting) continue;
      const { filePath, wanted } = entry;
      running = { id, filePath, wanted, outdated: false };
      if (!isRetry(entry)) startedSinceIdle += 1;
      void run(entry.filePath, entry.mime);
      return true;
    }
    startedSinceIdle = 0;
    return false;
  }

  async function run(filePath: string, mime: ImageMime): Promise<void> {
    let copy: LoadedCopy;
    try {
      copy = await load(filePath, mime);
    } catch {
      copy = {
        ok: false,
        reason: "unreadable",
        message: "the image reader stopped",
      };
    }
    finish(copy);
  }

  function finish(copy: LoadedCopy): void {
    let served: Entry | undefined;
    for (const [id, entry] of entries) {
      if (isServed(id, entry) && !isOlder(copy, entry, running!)) {
        served = entry;
      }
    }
    running = null;

    if (served !== undefined) {
      retireBitmap(served);
      served.waiting = false;
      if (copy.ok) {
        const { pages: _pages, channels: _channels, ...header } = copy.header;
        served.bitmap = copy.bitmap;
        served.stamp = header.stamp;
        served.failure = null;
        onRead({ ...header, filePath: served.filePath, mime: served.mime });
      } else {
        served.failure = copy;
      }
    } else if (copy.ok) {
      copy.bitmap.close();
    }

    const startedAnother = startNext();
    if (served !== undefined || startedAnother) publish();
  }

  function buildSnapshot(): WorkingCopySnapshot {
    const bitmaps = new Map<string, ImageBitmap>();
    const status = new Map<string, ImageLoadStatus>();
    const reasons = new Map<string, string>();
    const stamps = new Map<string, FileStamp>();
    let anyWaiting = false;
    let toStart = 0;
    for (const [id, entry] of entries) {
      if (entry.waiting && !isRetry(entry)) {
        anyWaiting = true;
        if (!isServed(id, entry)) toStart += 1;
      }
      if (entry.stamp !== null) stamps.set(id, entry.stamp);
      if (entry.bitmap !== null) bitmaps.set(id, entry.bitmap);
      else if (entry.failure !== null) {
        status.set(id, entry.failure.reason);
        if (entry.failure.reason === "unreadable") {
          reasons.set(id, entry.failure.message);
        }
      } else if (entry.waiting) status.set(id, "loading");
    }
    return {
      bitmaps,
      status,
      reasons,
      stamps,
      progress: anyWaiting
        ? {
            // None is started yet while a retry runs.
            current: Math.max(1, startedSinceIdle),
            total: startedSinceIdle + toStart,
          }
        : null,
    };
  }

  function publish(): void {
    snapshot = buildSnapshot();
    for (const listener of [...listeners]) listener();
    // Last, because drawing a closed ImageBitmap throws: by now every listener
    // has the snapshot without these.
    const closing = replaced;
    replaced = [];
    for (const bitmap of closing) bitmap.close();
  }

  return {
    sync: (pool) => {
      const previous = entries;
      let changed = false;
      entries = new Map();
      for (const item of pool) {
        const known = previous.get(item.id);
        if (known !== undefined && known.filePath === item.filePath) {
          entries.set(item.id, known);
          const { stamp } = item;
          if (stamp === undefined || sameValue(stamp, known.wanted)) continue;
          known.wanted = stamp;
          // The pool can also have learned it from this very picture.
          if (known.waiting || sameValue(stamp, known.stamp)) continue;
          askAgain(known);
          changed = true;
          continue;
        }
        changed = true;
        entries.set(item.id, {
          filePath: item.filePath,
          mime: item.mime,
          wanted: item.stamp,
          waiting: true,
          bitmap: null,
          stamp: null,
          failure: null,
        });
      }
      for (const [id, entry] of previous) {
        if (entries.get(id) === entry) continue;
        changed = true;
        retireBitmap(entry);
      }
      if (!changed) return;
      startNext();
      publish();
    },

    reload: (imageIds) => {
      let changed = false;
      for (const id of imageIds) {
        const entry = entries.get(id);
        if (entry === undefined) continue;
        if (!entry.waiting || isRetry(entry)) {
          askAgain(entry);
        } else if (running !== null && isServed(id, entry)) {
          running.outdated = true;
        } else {
          continue;
        }
        changed = true;
      }
      if (!changed) return;
      startNext();
      publish();
    },

    retryFailed: () => {
      const failed = [...entries.values()].filter(
        (entry) => entry.failure !== null && !entry.waiting,
      );
      if (failed.length === 0) return;
      for (const entry of failed) entry.waiting = true;
      if (startNext()) publish();
    },

    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    getSnapshot: () => snapshot,

    dispose: () => {
      if (entries.size === 0) return;
      for (const entry of entries.values()) retireBitmap(entry);
      entries = new Map();
      publish();
    },
  };
}
