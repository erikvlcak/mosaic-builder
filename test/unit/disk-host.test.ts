import { mkdir, readFile, writeFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerDisk } from "../../src/main/disk/disk-handler";
import {
  createDiskHost,
  type DiskProcess,
} from "../../src/main/disk/disk-host";
import type {
  DiskAnswer,
  DiskRequest,
} from "../../src/main/disk/disk-protocol";
import { tempDir } from "../helpers/temp-dir";

class FakeProcess implements DiskProcess {
  readonly got: DiskRequest[] = [];
  killed = false;
  answer: (a: DiskAnswer) => void = () => {};
  exit: () => void = () => {};

  postMessage(r: DiskRequest): void {
    this.got.push(r);
  }
  onMessage(cb: (a: DiskAnswer) => void): void {
    this.answer = cb;
  }
  onExit(cb: () => void): void {
    this.exit = cb;
  }
  kill(): void {
    this.killed = true;
  }

  give(index: number, result: unknown): void {
    this.answer({ id: this.got[index]!.id, ok: true, result });
  }
}

const SILENT = expect.objectContaining({
  code: "ETIMEDOUT",
  message: "the drive doesn't answer",
}) as unknown;

describe("createDiskHost", () => {
  let started: FakeProcess[];
  const setUp = () =>
    createDiskHost(() => {
      const next = new FakeProcess();
      started.push(next);
      return next;
    });

  beforeEach(() => {
    vi.useFakeTimers();
    started = [];
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** What became of it so far. */
  function follow(promise: Promise<unknown>) {
    const seen: { value?: unknown; error?: unknown } = {};
    promise.then(
      (value) => (seen.value = value),
      (error: unknown) => (seen.error = error),
    );
    return seen;
  }

  it("asks everything at once, and one that hangs costs only itself", async () => {
    const disk = setUp();
    const dead = follow(disk.readText("/dead/a.mosaic"));
    const own = follow(disk.readText("/own/b.mosaic"));
    started[0]!.give(1, "b");
    await vi.advanceTimersByTimeAsync(19_000);
    expect([own.value, dead]).toEqual(["b", {}]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(dead.error).toEqual(SILENT);
    expect(started).toHaveLength(1);
  });

  it("waits only briefly for a folder that hangs, until it answers again", async () => {
    const disk = setUp();
    follow(disk.stat("/dead/a.png"));
    await vi.advanceTimersByTimeAsync(20_000);
    const file = follow(disk.stat("/dead/b.png"));
    const folder = follow(disk.listFolder("/dead"));
    const other = follow(disk.listFolder("/own"));
    await vi.advanceTimersByTimeAsync(2_000);
    expect([file.error, folder.error, other]).toEqual([SILENT, SILENT, {}]);

    for (const i of [0, 1, 2]) started[0]!.give(i, null);
    const awake = follow(disk.stat("/dead/c.png"));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(awake).toEqual({});
  });

  it("starts a new process before the hanging calls use up the old one", async () => {
    const disk = setUp();
    for (let i = 0; i < 32; i++) follow(disk.stat(`/dead/${i}/a.png`));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(started[0]!.killed).toBe(true);
    const next = follow(disk.stat("/own/a.png"));
    started[1]!.give(0, "found");
    await vi.advanceTimersByTimeAsync(0);
    expect(next.value).toBe("found");
  });

  it("fails what a process that died was doing, and starts another", async () => {
    const disk = setUp();
    const lost = follow(disk.stat("/a"));
    started[0]!.exit();
    await vi.advanceTimersByTimeAsync(0);
    expect(lost.error).toMatchObject({ message: "the disk reader stopped" });
    const next = follow(disk.stat("/a"));
    // The dead one's answer was still on its way.
    started[0]!.give(0, "old");
    started[1]!.give(0, "new");
    await vi.advanceTimersByTimeAsync(0);
    expect(next.value).toBe("new");
  });
});

describe("with the disk behind it", () => {
  const at = tempDir("disk-host");
  /** Copies every message, as `postMessage` does between processes. */
  const disk = createDiskHost(() => {
    let give: (a: DiskAnswer) => void = () => {};
    return {
      postMessage: (r) =>
        void answerDisk(structuredClone(r)).then((a) =>
          give(structuredClone(a)),
        ),
      onMessage: (cb) => {
        give = cb;
      },
      onExit: () => {},
      kill: () => {},
    };
  });

  it("writes, replaces, reads and removes", async () => {
    const target = at("a.txt");
    await writeFile(target, "before");
    const destination = await disk.findDestination(target);
    await disk.writeNew(at("a.tmp"), "after", destination.mode);
    await disk.replaceFile(at("a.tmp"), destination);
    expect(await readFile(target, "utf8")).toBe("after");
    expect(await disk.readText(target)).toBe("after");
    expect(await disk.stat(target)).toMatchObject({ kind: "file", bytes: 5 });
    await disk.remove(target);
    await expect(disk.stat(target)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("never writes over a file", async () => {
    await writeFile(at("there"), "before");
    await expect(disk.writeNew(at("there"), "x")).rejects.toMatchObject({
      code: "EEXIST",
    });
  });

  it("lists a folder, and says where a path leads", async () => {
    await mkdir(at("folder"));
    await writeFile(at("folder/a.png"), "");
    expect(await disk.stat(at("folder"))).toMatchObject({ kind: "folder" });
    expect(await disk.listFolder(at("folder"))).toMatchObject({
      ok: true,
      entries: [{ name: "a.png" }],
    });
    expect(await disk.realPath(at("folder"))).toBe(at("folder"));
  });
});
