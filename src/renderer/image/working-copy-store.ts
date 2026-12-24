import type { FileStamp } from "../../preload/api";
import type { ImageMime, ImagePoolItem } from "../model/pool";

export type ImageLoadStatus = "loading" | "unreadable" | "missing";

/** `current` is 1-based. */
export interface LoadProgress {
  current: number;
  total: number;
}

export type LoadedCopy =
  | { ok: true; bitmap: ImageBitmap; stamp: FileStamp }
  | { ok: false; reason: "missing" | "unreadable" };

/** An image is in `bitmaps` or in `status`, never in both. */
export interface WorkingCopySnapshot {
  bitmaps: Map<string, ImageBitmap>;
  status: ReadonlyMap<string, ImageLoadStatus>;
  /**
   * The file each picture was read from. An image that loads again has a
   * picture and no stamp, because the picture may be out of date.
   */
  stamps: ReadonlyMap<string, FileStamp>;
  progress: LoadProgress | null;
}

export interface WorkingCopyStore {
  /** Follows the pool: drops what left it, loads what it has no picture of. */
  sync: (pool: readonly ImagePoolItem[]) => void;
  /** Loads images again whose file may have changed under the same path. */
  reload: (imageIds: readonly string[]) => void;
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => WorkingCopySnapshot;
  /** Only empties the store: StrictMode mounts again and syncs after it. */
  dispose: () => void;
}

interface Entry {
  readonly filePath: string;
  readonly mime: ImageMime;
  /** Stays true while its load runs, until a result arrives. */
  waiting: boolean;
  bitmap: ImageBitmap | null;
  stamp: FileStamp | null;
  failure: "missing" | "unreadable" | null;
}

interface RunningLoad {
  readonly id: string;
  readonly filePath: string;
  /** Asked to reload meanwhile: it may have read the file's old content. */
  outdated: boolean;
}

export function createWorkingCopyStore(
  load: (filePath: string, mime: ImageMime) => Promise<LoadedCopy>,
): WorkingCopyStore {
  let entries = new Map<string, Entry>();
  let running: RunningLoad | null = null;
  let startedSinceIdle = 0;
  let replaced: ImageBitmap[] = [];
  let snapshot: WorkingCopySnapshot = {
    bitmaps: new Map(),
    status: new Map(),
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

  function retireBitmap(entry: Entry): void {
    if (entry.bitmap !== null) replaced.push(entry.bitmap);
    entry.bitmap = null;
  }

  function startNext(): boolean {
    if (running !== null) return false;
    for (const [id, entry] of entries) {
      if (!entry.waiting) continue;
      running = { id, filePath: entry.filePath, outdated: false };
      startedSinceIdle += 1;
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
      copy = { ok: false, reason: "unreadable" };
    }
    finish(copy);
  }

  function finish(copy: LoadedCopy): void {
    let served: Entry | undefined;
    for (const [id, entry] of entries) {
      if (isServed(id, entry)) served = entry;
    }
    running = null;

    if (served !== undefined) {
      retireBitmap(served);
      served.waiting = false;
      if (copy.ok) {
        served.bitmap = copy.bitmap;
        served.stamp = copy.stamp;
      } else {
        served.failure = copy.reason;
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
    const stamps = new Map<string, FileStamp>();
    let anyWaiting = false;
    let toStart = 0;
    for (const [id, entry] of entries) {
      if (entry.waiting) {
        anyWaiting = true;
        if (!isServed(id, entry)) toStart += 1;
      }
      if (entry.stamp !== null) stamps.set(id, entry.stamp);
      if (entry.bitmap !== null) bitmaps.set(id, entry.bitmap);
      else if (entry.waiting) status.set(id, "loading");
      else if (entry.failure !== null) status.set(id, entry.failure);
    }
    return {
      bitmaps,
      status,
      stamps,
      progress: anyWaiting
        ? { current: startedSinceIdle, total: startedSinceIdle + toStart }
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
          continue;
        }
        changed = true;
        entries.set(item.id, {
          filePath: item.filePath,
          mime: item.mime,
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
        if (!entry.waiting) {
          entry.waiting = true;
          entry.stamp = null;
          entry.failure = null;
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
