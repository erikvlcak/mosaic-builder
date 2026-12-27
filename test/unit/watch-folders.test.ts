import { writeFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFolderWatches } from "../../src/main/folders/watch-folders";
import { tempDir } from "../helpers/temp-dir";

/** Stands in for the disk: a test says what changes, and when. */
function fakeDisk() {
  const watched = new Map<string, { change(): void; fail(): void }>();
  const missing = new Set<string>();
  const started: string[] = [];
  const watch = (folder: string, onChange: () => void) => {
    started.push(folder);
    if (missing.has(folder)) throw new Error("ENOENT");
    let onError = (): void => {};
    watched.set(folder, { change: onChange, fail: () => onError() });
    return {
      on: (_event: "error", handler: () => void) => {
        onError = handler;
      },
      close: () => {
        watched.delete(folder);
      },
    };
  };
  return { watched, missing, started, watch };
}

describe("createFolderWatches", () => {
  const send = vi.fn<(folder: string) => void>();
  let disk: ReturnType<typeof fakeDisk>;
  let watches: ReturnType<typeof createFolderWatches>;

  beforeEach(() => {
    vi.useFakeTimers();
    send.mockClear();
    disk = fakeDisk();
    watches = createFolderWatches(send, disk.watch);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("reports a burst of changes once, when it is over", () => {
    watches.set(["/a", "/b"]);
    for (let i = 0; i < 5; i++) {
      disk.watched.get("/a")!.change();
      vi.advanceTimersByTime(100);
    }
    expect(send).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(send.mock.calls).toEqual([["/a"]]);

    disk.watched.get("/a")!.change();
    vi.advanceTimersByTime(200);
    expect(send.mock.calls).toEqual([["/a"], ["/a"]]);
  });

  it("reports about every second while a large file is being written", () => {
    watches.set(["/a"]);
    for (let ms = 0; ms < 3000; ms += 50) {
      disk.watched.get("/a")!.change();
      vi.advanceTimersByTime(50);
    }
    expect(send.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(send.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it("watches exactly the folders it was given last, and leaves the kept ones alone", () => {
    watches.set(["/a", "/b"]);
    disk.watched.get("/a")!.change();
    disk.watched.get("/b")!.change();
    watches.set(["/b", "/c"]);
    expect([...disk.watched.keys()]).toEqual(["/b", "/c"]);
    expect(disk.started).toEqual(["/a", "/b", "/c"]);
    vi.runAllTimers();
    expect(send.mock.calls).toEqual([["/b"]]);
  });

  it("reports a missing folder once, however often it is asked for, and again when it is back", () => {
    disk.missing.add("/usb");
    watches.set(["/usb"]);
    vi.runAllTimers();
    watches.set(["/usb"]);
    vi.runAllTimers();
    expect(send.mock.calls).toEqual([["/usb"]]);

    disk.missing.clear();
    watches.set(["/usb"]);
    vi.runAllTimers();
    expect(send.mock.calls).toEqual([["/usb"], ["/usb"]]);
    expect([...disk.watched.keys()]).toEqual(["/usb"]);
  });

  it("reports a folder whose watcher fails once, and stops watching it", () => {
    watches.set(["/a", "/b"]);
    disk.watched.get("/a")!.fail();
    vi.runAllTimers();
    expect(send.mock.calls).toEqual([["/a"]]);
    expect([...disk.watched.keys()]).toEqual(["/b"]);
  });

  describe("a folder that comes in two spellings", () => {
    const joined = "/data/sn\u00edmky";
    const apart = "/data/sni\u0301mky";

    it("keeps its one watcher, and is reported as it was spelled last", () => {
      watches.set([apart]);
      disk.watched.get(apart)!.change();
      watches.set([joined]);
      expect(disk.started).toEqual([apart]);
      expect([...disk.watched.keys()]).toEqual([apart]);
      vi.runAllTimers();
      expect(send.mock.calls).toEqual([[joined]]);

      watches.set([]);
      expect(disk.watched.size).toBe(0);
    });

    it("is watched once when one set has both", () => {
      watches.set([apart, joined]);
      watches.set([apart, joined]);
      expect(disk.started).toHaveLength(1);
    });

    it("is tried once with each set while it is missing, and reported once", () => {
      disk.missing.add(joined).add(apart);
      watches.set([apart, joined]);
      expect(disk.started).toHaveLength(1);
      watches.set([apart]);
      expect(disk.started).toHaveLength(2);
      vi.runAllTimers();
      expect(send).toHaveBeenCalledTimes(1);
    });
  });

  describe("on a drive that may not answer", () => {
    it("is watched once it has answered, and only if it is still wanted", async () => {
      const answers = new Map<string, () => void>();
      watches = createFolderWatches(
        send,
        disk.watch,
        (folder) =>
          new Promise<void>((resolve) => answers.set(folder, resolve)),
      );
      watches.set(["/slow", "/dead", "/left"]);
      watches.set(["/slow", "/dead"]);
      expect(answers.size).toBe(3);
      const ready = watches.ready("/slow");
      answers.get("/slow")!();
      answers.get("/left")!();
      await ready;
      // On a hanging drive the call to watch would stop the whole app.
      expect(disk.started).toEqual(["/slow"]);
      await watches.ready("/elsewhere");
    });

    it("counts as changed when it doesn't answer, and is tried with the next set", async () => {
      const answer = vi
        .fn<(folder: string) => Promise<void>>()
        .mockRejectedValueOnce(new Error("silent"))
        .mockResolvedValue();
      watches = createFolderWatches(send, disk.watch, answer);
      watches.set(["/dead"]);
      await watches.ready("/dead");
      vi.runAllTimers();
      expect(send.mock.calls).toEqual([["/dead"]]);
      expect(disk.started).toEqual([]);
      watches.set(["/dead"]);
      await watches.ready("/dead");
      expect(disk.started).toEqual(["/dead"]);
    });
  });

  it("is silent once closed", () => {
    watches.set(["/a"]);
    disk.watched.get("/a")!.change();
    watches.close();
    vi.runAllTimers();
    expect(send).not.toHaveBeenCalled();
    expect(disk.watched.size).toBe(0);
  });
});

describe("on the disk", () => {
  const at = tempDir("watch");

  it("reports a new file with its folder", async () => {
    const send = vi.fn<(folder: string) => void>();
    const watches = createFolderWatches(send);
    watches.set([at()]);
    let files = 0;
    // A new file each time: the system can miss one made while the watch is
    // still starting.
    await vi.waitFor(
      async () => {
        await writeFile(at(`${files++}.png`), "");
        expect(send).toHaveBeenCalledWith(at());
      },
      { timeout: 5000, interval: 300 },
    );
    watches.close();
  });
});
