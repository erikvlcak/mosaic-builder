import type {
  FileStamp,
  MosaicApi,
  OpenImagesMime,
  PreviewResult,
} from "../../preload/api";

export interface PreviewSource {
  path: string;
  mime: OpenImagesMime;
  /** Without it, any picture of the file will do, whenever it was read. */
  stamp?: FileStamp | undefined;
}

export type PreviewSize = "small" | "large";

export type Preview =
  | { status: "loading" }
  | {
      status: "ready";
      /** For an `<img>`; the page's CSP forbids to `fetch` it. */
      url: string;
      blob: Blob;
      /** The original's size, not the preview's. */
      width: number;
      height: number;
    }
  | { status: "failed"; message: string };

export interface PreviewStore {
  /**
   * What there is now; it never starts work. A file that changed keeps its old
   * preview until the new one is there, because a row that goes empty with
   * every save of its file would flicker.
   */
  get: (source: PreviewSource, size: PreviewSize) => Preview;
  /**
   * Says that something on screen needs it, until the returned function is
   * called, once. Only a wanted preview is sure to stay.
   */
  want: (source: PreviewSource, size: PreviewSize) => () => void;
  /** Tries what failed once more: a file can become readable without changing. */
  retryFailed: (this: void) => void;
  subscribe: (listener: () => void) => () => void;
}

/** One file in one size. */
interface Entry {
  readonly source: PreviewSource;
  /** The file as it was last wanted. */
  stamp: FileStamp | undefined;
  /** How many want it now. */
  wishes: number;
  /** Still to be asked for, also when the file changed since. */
  due: boolean;
  /**
   * It was missing when it was read. A file that is moved back, or whose drive
   * is, has the same stamp as before, so the next wish tries it again.
   */
  missing: boolean;
  preview: Exclude<Preview, { status: "loading" }> | null;
}

/** In the order they are asked for: the pointer rests on what wants a large one. */
const SIZES: readonly PreviewSize[] = ["large", "small"];

const MAX_PX: Record<PreviewSize, number> = { small: 112, large: 480 };

/** How many are kept, wanted or not. */
const LIMITS: Record<PreviewSize, number> = { small: 500, large: 20 };

const LOADING: Preview = { status: "loading" };

/**
 * The previews of the file tree (file tree, design D6). It asks for one at a
 * time, because main can't take a request back: whatever has scrolled away
 * meanwhile is dropped here instead.
 */
export function createPreviewStore(
  load: MosaicApi["loadPreview"],
): PreviewStore {
  // By path, the one wanted last at the end.
  const entries: Record<PreviewSize, Map<string, Entry>> = {
    small: new Map(),
    large: new Map(),
  };
  let running: Entry | null = null;
  const listeners = new Set<() => void>();

  function startNext(): void {
    if (running !== null) return;
    for (const size of SIZES) {
      for (const entry of entries[size].values()) {
        if (!entry.due || entry.wishes === 0) continue;
        running = entry;
        entry.due = false;
        entry.missing = false;
        void run(entry, size);
        return;
      }
    }
  }

  async function run(entry: Entry, size: PreviewSize): Promise<void> {
    const { path, mime } = entry.source;
    let result: PreviewResult;
    try {
      result = await load(path, mime, MAX_PX[size]);
    } catch {
      const message = "the image can't be read";
      result = { ok: false, reason: "unreadable", message };
    }
    running = null;
    // Due again: the file changed meanwhile, and this may be half of it.
    if (!entry.due) {
      revoke(entry);
      entry.preview = toPreview(result);
      entry.missing = !result.ok && result.reason === "missing";
      dropOldest(size);
    }
    startNext();
    for (const listener of [...listeners]) listener();
  }

  function dropOldest(size: PreviewSize): void {
    const kept = entries[size];
    for (const [path, entry] of kept) {
      if (kept.size <= LIMITS[size]) return;
      if (entry.wishes > 0) continue;
      kept.delete(path);
      revoke(entry);
    }
  }

  return {
    get: ({ path }, size) => entries[size].get(path)?.preview ?? LOADING,

    want: (source, size) => {
      const { path, stamp } = source;
      const known = entries[size];
      const entry = known.get(path) ?? {
        source,
        stamp,
        wishes: 0,
        due: true,
        missing: false,
        preview: null,
      };
      if (stamp !== undefined && !sameStamp(stamp, entry.stamp)) {
        entry.stamp = stamp;
        entry.due = true;
      }
      if (entry.missing) entry.due = true;
      entry.wishes += 1;
      known.delete(path);
      known.set(path, entry);
      startNext();

      return () => {
        entry.wishes -= 1;
        const empty = entry.preview === null && entry !== running;
        if (entry.wishes === 0 && empty) known.delete(path);
      };
    },

    retryFailed: () => {
      for (const size of SIZES) {
        for (const entry of entries[size].values()) {
          // One that is being read has its new try already. Due again, it would
          // lose the answer.
          if (entry === running) continue;
          if (entry.preview?.status === "failed") entry.due = true;
        }
      }
      startNext();
    },

    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

function toPreview(result: PreviewResult): NonNullable<Entry["preview"]> {
  if (!result.ok) return { status: "failed", message: result.message };
  const { width, height, webp } = result.preview;
  const blob = new Blob([webp], { type: "image/webp" });
  const url = URL.createObjectURL(blob);
  return { status: "ready", url, blob, width, height };
}

function revoke(entry: Entry): void {
  if (entry.preview?.status === "ready") URL.revokeObjectURL(entry.preview.url);
}

function sameStamp(a: FileStamp, b: FileStamp | undefined): boolean {
  return a.bytes === b?.bytes && a.mtimeMs === b.mtimeMs;
}
