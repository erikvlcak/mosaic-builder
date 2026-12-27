import { describe, it, expect, vi } from "vitest";
import {
  createWorkingCopyStore,
  type LoadedCopy,
} from "../../src/renderer/image/working-copy-store";
import type { FileStamp, ImageHeader } from "../../src/preload/api";
import type { OriginalFile } from "../../src/renderer/model/original-file";
import type { ImageMime, ImagePoolItem } from "../../src/renderer/model/pool";

function img(id: string, filePath = `/x/${id}.png`): ImagePoolItem {
  return {
    id,
    filename: `${id}.png`,
    filePath,
    mime: "image/png",
    width: 8000,
    height: 8000,
    bitDepth: 8,
  };
}

/** The image, as a header of the file at the time `mtimeMs` describes it. */
const at = (id: string, mtimeMs: number): ImagePoolItem => ({
  ...img(id),
  stamp: { bytes: 1, mtimeMs },
});

function headerAt(stamp: FileStamp): ImageHeader {
  return { width: 8000, height: 8000, bitDepth: 8, pages: 1, stamp };
}

function fakeBitmap() {
  const close = vi.fn();
  const bitmap: ImageBitmap = { width: 2048, height: 2048, close };
  return { bitmap, close };
}

function setup() {
  const requests: {
    filePath: string;
    resolve: (copy: LoadedCopy) => void;
    reject: (err: Error) => void;
  }[] = [];
  const onRead = vi.fn<(file: OriginalFile) => void>();
  const store = createWorkingCopyStore(
    (filePath: string, _mime: ImageMime) =>
      new Promise<LoadedCopy>((resolve, reject) => {
        requests.push({ filePath, resolve, reject });
      }),
    onRead,
  );
  const listener = vi.fn();
  store.subscribe(listener);

  function request(index: number) {
    const found = requests[index];
    if (found === undefined) throw new Error(`no load number ${index}`);
    return found;
  }
  // One turn of the event loop runs everything a settled load sets off.
  const settled = () => new Promise<void>((done) => setImmediate(done));

  return {
    store,
    listener,
    onRead,
    paths: () => requests.map((r) => r.filePath),
    succeed: async (index: number, stamp = { bytes: index, mtimeMs: 1 }) => {
      const made = fakeBitmap();
      const header = headerAt(stamp);
      request(index).resolve({ ok: true, bitmap: made.bitmap, header });
      await settled();
      return made;
    },
    fail: async (
      index: number,
      reason: "missing" | "unreadable",
      message = "why",
    ) => {
      request(index).resolve({ ok: false, reason, message });
      await settled();
    },
    crash: async (index: number) => {
      request(index).reject(new Error("the image reader stopped"));
      await settled();
    },
  };
}

describe("working-copy store: loading a batch", () => {
  it("loads twelve images one at a time in pool order and counts them", async () => {
    const { store, paths, succeed } = setup();
    const pool = Array.from({ length: 12 }, (_, i) => img(`i${i + 1}`));
    store.sync(pool);

    for (let i = 0; i < 12; i++) {
      expect(paths()).toHaveLength(i + 1);
      expect(paths()[i]).toBe(`/x/i${i + 1}.png`);
      expect(store.getSnapshot().progress).toEqual({
        current: i + 1,
        total: 12,
      });
      expect(store.getSnapshot().status.get(`i${i + 1}`)).toBe("loading");
      const { bitmap } = await succeed(i);
      expect(store.getSnapshot().bitmaps.get(`i${i + 1}`)).toBe(bitmap);
      expect(store.getSnapshot().status.has(`i${i + 1}`)).toBe(false);
    }

    expect(paths()).toHaveLength(12);
    expect(store.getSnapshot().progress).toBeNull();
  });

  it("raises the total for images added meanwhile and starts again at 1 after a pause", async () => {
    const { store, succeed } = setup();
    store.sync([img("a"), img("b")]);
    await succeed(0);
    store.sync([img("a"), img("b"), img("c")]);
    expect(store.getSnapshot().progress).toEqual({ current: 2, total: 3 });
    await succeed(1);
    await succeed(2);
    expect(store.getSnapshot().progress).toBeNull();

    store.sync([img("a"), img("b"), img("c"), img("d")]);
    expect(store.getSnapshot().progress).toEqual({ current: 1, total: 1 });
  });

  it("stops counting an image removed before its turn and never loads it", async () => {
    const { store, paths, succeed } = setup();
    store.sync([img("a"), img("b"), img("c")]);
    store.sync([img("a"), img("c")]);
    expect(store.getSnapshot().progress).toEqual({ current: 1, total: 2 });
    await succeed(0);
    expect(paths()).toEqual(["/x/a.png", "/x/c.png"]);
  });
});

describe("working-copy store: following the pool", () => {
  it("loads an image again when it comes back after its removal", async () => {
    const { store, paths, succeed } = setup();
    store.sync([img("a")]);
    const first = await succeed(0);

    store.sync([]);
    expect(store.getSnapshot().bitmaps.has("a")).toBe(false);
    expect(first.close).toHaveBeenCalledTimes(1);

    store.sync([img("a")]);
    expect(store.getSnapshot().status.get("a")).toBe("loading");
    const second = await succeed(1);
    expect(paths()).toEqual(["/x/a.png", "/x/a.png"]);
    expect(store.getSnapshot().bitmaps.get("a")).toBe(second.bitmap);
  });

  it("loads from the new path after a relink, and from the old one after its undo", async () => {
    const { store, paths, succeed } = setup();
    store.sync([img("a", "/old/a.png")]);
    const old = await succeed(0);

    store.sync([img("a", "/new/a.png")]);
    expect(store.getSnapshot().bitmaps.has("a")).toBe(false);
    expect(old.close).toHaveBeenCalledTimes(1);
    const relinked = await succeed(1);
    expect(store.getSnapshot().bitmaps.get("a")).toBe(relinked.bitmap);

    store.sync([img("a", "/old/a.png")]);
    const undone = await succeed(2);
    expect(store.getSnapshot().bitmaps.get("a")).toBe(undone.bitmap);
    expect(paths()).toEqual(["/old/a.png", "/new/a.png", "/old/a.png"]);
  });

  it("drops and closes a result whose image left the pool meanwhile", async () => {
    const { store, succeed } = setup();
    store.sync([img("a")]);
    store.sync([]);
    expect(store.getSnapshot().progress).toBeNull();
    const late = await succeed(0);
    expect(late.close).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().bitmaps.size).toBe(0);
  });

  it("drops and closes a result whose image changed path meanwhile, then loads the new path", async () => {
    const { store, paths, succeed } = setup();
    store.sync([img("a", "/old/a.png")]);
    store.sync([img("a", "/new/a.png")]);
    expect(paths()).toEqual(["/old/a.png"]);

    const late = await succeed(0);
    expect(late.close).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().bitmaps.has("a")).toBe(false);
    expect(paths()).toEqual(["/old/a.png", "/new/a.png"]);
    const wanted = await succeed(1);
    expect(store.getSnapshot().bitmaps.get("a")).toBe(wanted.bitmap);
  });

  it("uses the load already running when its image comes back before the result", async () => {
    const { store, paths, succeed } = setup();
    store.sync([img("a")]);
    store.sync([]);
    store.sync([img("a")]);
    expect(store.getSnapshot().progress).toEqual({ current: 1, total: 1 });
    const { bitmap, close } = await succeed(0);
    expect(store.getSnapshot().bitmaps.get("a")).toBe(bitmap);
    expect(close).not.toHaveBeenCalled();
    expect(paths()).toHaveLength(1);
  });
});

describe("working-copy store: images that can't be loaded", () => {
  it("marks each failure and goes on with the rest", async () => {
    const { store, succeed, fail, crash } = setup();
    store.sync([img("a"), img("b"), img("c"), img("d")]);
    await fail(0, "unreadable");
    await fail(1, "missing");
    await crash(2);
    const { bitmap } = await succeed(3);

    const { bitmaps, status, progress } = store.getSnapshot();
    expect([...status]).toEqual([
      ["a", "unreadable"],
      ["b", "missing"],
      ["c", "unreadable"],
    ]);
    expect([...bitmaps]).toEqual([["d", bitmap]]);
    expect(progress).toBeNull();
  });

  it("keeps the reason of each unreadable image until it has a picture", async () => {
    const { store, succeed, fail } = setup();
    store.sync([img("a"), img("b")]);
    await fail(0, "unreadable", "it is damaged");
    await fail(1, "missing", "it is gone");
    // The panel of a missing one says so itself.
    expect([...store.getSnapshot().reasons]).toEqual([["a", "it is damaged"]]);
    store.retryFailed();
    expect(store.getSnapshot().reasons.get("a")).toBe("it is damaged");
    await succeed(2);
    expect(store.getSnapshot().reasons.size).toBe(0);
  });

  it("does not try a failed image again by itself", async () => {
    const { store, paths, fail } = setup();
    store.sync([img("a")]);
    await fail(0, "unreadable");
    store.sync([img("a"), img("b")]);
    expect(paths()).toEqual(["/x/a.png", "/x/b.png"]);
  });
});

describe("working-copy store: reload", () => {
  it("loads the same path again and keeps the old picture until the new one is there", async () => {
    const { store, paths, succeed } = setup();
    store.sync([img("a")]);
    const old = await succeed(0);

    store.reload(["a"]);
    expect(paths()).toEqual(["/x/a.png", "/x/a.png"]);
    expect(store.getSnapshot().bitmaps.get("a")).toBe(old.bitmap);
    expect(store.getSnapshot().status.has("a")).toBe(false);
    expect(store.getSnapshot().progress).toEqual({ current: 1, total: 1 });
    expect(old.close).not.toHaveBeenCalled();

    const fresh = await succeed(1);
    expect(store.getSnapshot().bitmaps.get("a")).toBe(fresh.bitmap);
    expect(old.close).toHaveBeenCalledTimes(1);
  });

  it("has the stamp of a picture's file, but none while it loads again", async () => {
    const { store, succeed, fail } = setup();
    store.sync([img("a")]);
    expect(store.getSnapshot().stamps.size).toBe(0);
    await succeed(0);
    expect(store.getSnapshot().stamps.get("a")).toEqual({
      bytes: 0,
      mtimeMs: 1,
    });
    store.reload(["a"]);
    expect(store.getSnapshot().stamps.size).toBe(0);
    await succeed(1);
    expect(store.getSnapshot().stamps.get("a")?.bytes).toBe(1);
    store.reload(["a"]);
    await fail(2, "unreadable");
    expect(store.getSnapshot().stamps.size).toBe(0);
  });

  it("takes the old picture away when the reload fails", async () => {
    const { store, succeed, fail } = setup();
    store.sync([img("a")]);
    const old = await succeed(0);
    store.reload(["a"]);
    await fail(1, "missing");
    expect(store.getSnapshot().bitmaps.has("a")).toBe(false);
    expect(store.getSnapshot().status.get("a")).toBe("missing");
    expect(old.close).toHaveBeenCalledTimes(1);
  });

  it("clears the mark of a failed image while it loads again", async () => {
    const { store, fail } = setup();
    store.sync([img("a")]);
    await fail(0, "missing");
    store.reload(["a"]);
    expect(store.getSnapshot().status.get("a")).toBe("loading");
  });

  it("replaces a load that is already running, whose file may have changed since", async () => {
    const { store, paths, succeed } = setup();
    store.sync([img("a")]);
    store.reload(["a"]);
    expect(paths()).toHaveLength(1);
    expect(store.getSnapshot().progress).toEqual({ current: 1, total: 2 });

    const outdated = await succeed(0);
    expect(outdated.close).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().bitmaps.has("a")).toBe(false);
    const fresh = await succeed(1);
    expect(store.getSnapshot().bitmaps.get("a")).toBe(fresh.bitmap);
  });
});

describe("working-copy store: a file that changes", () => {
  it("says what it read, before the picture is shown", async () => {
    const { store, onRead, succeed } = setup();
    store.sync([img("a")]);
    onRead.mockImplementation(() => {
      expect(store.getSnapshot().bitmaps.has("a")).toBe(false);
    });
    const stamp = { bytes: 1, mtimeMs: 5 };
    await succeed(0, stamp);
    const { pages: _pages, ...header } = headerAt(stamp);
    const file = { filePath: "/x/a.png", mime: "image/png" };
    expect(onRead.mock.calls).toEqual([[{ ...header, ...file }]]);
  });

  it("loads an image again whose file was read anew", async () => {
    const { store, paths, succeed } = setup();
    store.sync([at("a", 1)]);
    const old = await succeed(0, { bytes: 1, mtimeMs: 1 });
    store.sync([at("a", 2)]);
    expect(paths()).toHaveLength(2);
    expect(store.getSnapshot().bitmaps.get("a")).toBe(old.bitmap);
    expect(store.getSnapshot().stamps.size).toBe(0);
    const fresh = await succeed(1, { bytes: 1, mtimeMs: 2 });
    expect(store.getSnapshot().bitmaps.get("a")).toBe(fresh.bitmap);
  });

  it("has the picture already when the image only learns what was loaded", async () => {
    const { store, paths, succeed } = setup();
    store.sync([at("a", 1)]);
    await succeed(0, { bytes: 1, mtimeMs: 2 });
    store.sync([at("a", 2)]);
    expect(paths()).toHaveLength(1);
  });

  it("drops a picture that was read before the file changed, but not one read after", async () => {
    const { store, onRead, paths, succeed } = setup();
    store.sync([at("a", 1), at("b", 1)]);
    store.sync([at("a", 2), at("b", 1)]);
    const outdated = await succeed(0, { bytes: 1, mtimeMs: 1 });
    expect(outdated.close).toHaveBeenCalledTimes(1);
    expect(onRead).not.toHaveBeenCalled();
    expect(paths()).toEqual(["/x/a.png", "/x/a.png"]);
    await succeed(1, { bytes: 1, mtimeMs: 2 });

    store.sync([at("a", 2), at("b", 2)]);
    const { bitmap } = await succeed(2, { bytes: 1, mtimeMs: 2 });
    expect(store.getSnapshot().bitmaps.get("b")).toBe(bitmap);
    expect(paths()).toHaveLength(3);
  });

  it("takes a picture that is newer still, instead of loading for ever", async () => {
    const { store, paths, succeed } = setup();
    store.sync([at("a", 1)]);
    store.sync([at("a", 2)]);
    await succeed(0, { bytes: 1, mtimeMs: 1 });
    const { bitmap } = await succeed(1, { bytes: 1, mtimeMs: 3 });
    expect(store.getSnapshot().bitmaps.get("a")).toBe(bitmap);
    expect(paths()).toHaveLength(2);
  });
});

describe("working-copy store: trying again", () => {
  it("loads what failed once more, and keeps its mark until it knows better", async () => {
    const { store, paths, fail, succeed } = setup();
    store.sync([img("a"), img("b"), img("c")]);
    await fail(0, "missing");
    await fail(1, "unreadable");
    await succeed(2);

    store.retryFailed();
    const marks = () => [...store.getSnapshot().status];
    expect(marks()).toEqual([
      ["a", "missing"],
      ["b", "unreadable"],
    ]);
    expect(store.getSnapshot().progress).toBeNull();
    await fail(3, "missing");
    const { bitmap } = await succeed(4);
    expect(paths().slice(3)).toEqual(["/x/a.png", "/x/b.png"]);
    expect(marks()).toEqual([["a", "missing"]]);
    expect(store.getSnapshot().bitmaps.get("b")).toBe(bitmap);
  });

  it("does nothing when nothing failed, and doesn't ask twice at once", async () => {
    const { store, listener, paths, fail } = setup();
    store.sync([img("a")]);
    listener.mockClear();
    store.retryFailed();
    expect(listener).not.toHaveBeenCalled();
    await fail(0, "missing");
    store.retryFailed();
    store.retryFailed();
    expect(paths()).toHaveLength(2);
  });
});

describe("working-copy store: snapshots", () => {
  it("keeps the same snapshot and stays silent when nothing changes", async () => {
    const { store, listener, succeed } = setup();
    store.sync([img("a")]);
    await succeed(0);
    const before = store.getSnapshot();
    listener.mockClear();

    store.sync([{ ...img("a"), filename: "renamed.png" }]);
    store.reload([]);
    store.reload(["gone"]);

    expect(store.getSnapshot()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  it("makes a new bitmaps map for a change and tells its listeners until they leave", async () => {
    const { store, listener, succeed } = setup();
    const leaving = vi.fn();
    const leave = store.subscribe(leaving);
    store.sync([img("a")]);
    const before = store.getSnapshot();
    expect(leaving).toHaveBeenCalledTimes(1);
    leave();

    await succeed(0);
    expect(store.getSnapshot().bitmaps).not.toBe(before.bitmaps);
    expect(before.bitmaps.size).toBe(0);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(leaving).toHaveBeenCalledTimes(1);
  });

  it("closes a bitmap only after the listeners have the snapshot without it", async () => {
    const { store, succeed } = setup();
    store.sync([img("a")]);
    const { close } = await succeed(0);
    const seen: { held: boolean; closed: number }[] = [];
    store.subscribe(() =>
      seen.push({
        held: store.getSnapshot().bitmaps.has("a"),
        closed: close.mock.calls.length,
      }),
    );

    store.sync([]);
    expect(seen).toEqual([{ held: false, closed: 0 }]);
    expect(close).toHaveBeenCalledTimes(1);
  });
});

describe("working-copy store: dispose", () => {
  it("closes every bitmap once, empties the store and works again on the next sync", async () => {
    const { store, paths, succeed } = setup();
    store.sync([img("a"), img("b"), img("c")]);
    const a = await succeed(0);
    const b = await succeed(1);

    store.dispose();
    store.dispose();
    expect(a.close).toHaveBeenCalledTimes(1);
    expect(b.close).toHaveBeenCalledTimes(1);
    const { bitmaps, status, progress } = store.getSnapshot();
    expect([bitmaps.size, status.size, progress]).toEqual([0, 0, null]);

    const late = await succeed(2);
    expect(late.close).toHaveBeenCalledTimes(1);
    expect(paths()).toHaveLength(3);

    store.sync([img("a")]);
    expect(store.getSnapshot().progress).toEqual({ current: 1, total: 1 });
    const again = await succeed(3);
    expect(store.getSnapshot().bitmaps.get("a")).toBe(again.bitmap);
    expect(a.close).toHaveBeenCalledTimes(1);
    expect(b.close).toHaveBeenCalledTimes(1);
  });
});
