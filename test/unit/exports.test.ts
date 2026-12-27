import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  chmod,
  lstat,
  mkdir,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { onDisk, type Disk } from "../../src/main/disk/disk";
import { DriveSilentError } from "../../src/main/disk/silent";
import { checkOriginals } from "../../src/main/export/check-originals";
import type { ExportProcess } from "../../src/main/export/export-host";
import type {
  ExportCommand,
  ExportReport,
} from "../../src/main/export/export-protocol";
import {
  createExports,
  type StartOptions,
} from "../../src/main/export/exports";
import { ImageRefusedError } from "../../src/main/images/refused";
import type { RefusedServer } from "../../src/main/servers";
import type {
  ExportOriginal,
  ExportRequest,
  ImageHeader,
} from "../../src/preload/api";
import { tempDir } from "../helpers/temp-dir";

const HEADER = {
  width: 5,
  height: 4,
  bitDepth: 8,
  pages: 1,
  stamp: { bytes: 8, mtimeMs: 20, sample: "content" },
} satisfies ImageHeader;

const inRoot = tempDir("exports");
let out: string;
let temp: string;
let original: ExportOriginal;

beforeEach(async () => {
  out = inRoot("out");
  temp = inRoot("temp");
  for (const folder of [out, temp]) {
    await rm(folder, { recursive: true, force: true });
    await mkdir(folder);
  }
  const filePath = inRoot("a.png");
  await writeFile(filePath, "original");
  original = {
    imageId: "a",
    filePath,
    mime: "image/png",
    width: HEADER.width,
    height: HEADER.height,
    stamp: HEADER.stamp,
  };
});

const probe = vi.fn((): Promise<ImageHeader> => Promise.resolve(HEADER));

describe("checkOriginals", () => {
  const check = (stamp = original.stamp) =>
    checkOriginals([{ ...original, stamp }], probe);

  it("finds nothing when the file is the one that was read", async () => {
    expect(await check()).toEqual({ missing: [], changed: [] });
  });

  it.each(["width", "height"] as const)(
    "finds another %s than the editor has, also in the same file",
    async (side) => {
      original[side] += 1;
      expect(await check()).toEqual({
        missing: [],
        changed: [{ imageId: "a", header: HEADER }],
      });
    },
  );

  it("finds a file that is gone", async () => {
    probe.mockRejectedValueOnce(new ImageRefusedError("missing", "gone"));
    expect(await check()).toEqual({
      missing: ["a"],
      changed: [],
    });
  });

  it.each([
    ["size", { bytes: 1 }],
    ["modification time", { mtimeMs: 1 }],
    ["content", { sample: "other" }],
  ])("finds a changed %s and says what the file holds now", async (_n, by) => {
    expect(await check({ ...HEADER.stamp, ...by })).toEqual({
      missing: [],
      changed: [{ imageId: "a", header: HEADER }],
    });
  });

  it("says what a file holds that the editor has no picture of", async () => {
    expect(await check(null)).toEqual({
      missing: [],
      changed: [{ imageId: "a", header: HEADER }],
    });
  });

  it("has no header for a changed file that can't be read any more", async () => {
    probe.mockRejectedValueOnce(new ImageRefusedError("refused", "damaged"));
    expect(await check({ bytes: 0, mtimeMs: 0 })).toEqual({
      missing: [],
      changed: [{ imageId: "a", header: null }],
    });
  });

  it("calls no file changed that couldn't be looked at", async () => {
    probe.mockRejectedValueOnce(
      new ImageRefusedError("unread", "the drive doesn't answer"),
    );
    await expect(check()).rejects.toThrow(
      "a.png can't be read: the drive doesn't answer. Try again",
    );
  });
});

/** An export process that writes `content` as the finished file. */
class FakeProcess implements ExportProcess {
  readonly got: ExportCommand[] = [];
  /** Off: the test answers itself. */
  answers = true;
  killed = false;
  private report: (r: ExportReport) => void = () => {};
  private exit: () => void = () => {};

  postMessage(command: ExportCommand): void {
    this.got.push(command);
    if (!this.answers) return;
    void (async () => {
      if (command.kind === "finish") await writeFile(this.outPath, "finished");
      this.report({ kind: "done" });
    })();
  }
  onMessage(cb: (r: ExportReport) => void): void {
    this.report = cb;
  }
  onExit(cb: () => void): void {
    this.exit = cb;
  }
  onSpawn(): void {}
  kill(): boolean {
    this.killed = true;
    setImmediate(() => this.exit());
    return true;
  }

  say(r: ExportReport): void {
    this.report(r);
  }
  get job() {
    const [start] = this.got;
    if (start?.kind !== "start") throw new Error("not started");
    return start.job;
  }
  private get outPath(): string {
    return this.job.outPath;
  }
}

describe("createExports", () => {
  function setUp(disk: Partial<Disk> = {}, refused?: RefusedServer) {
    const child = new FakeProcess();
    const fork = vi.fn(() => child);
    const figureExports = createExports({
      fork,
      probe,
      tempDir: temp,
      disk: { ...onDisk, ...disk },
      ...(refused === undefined ? {} : { refused }),
    });
    return { child, fork, figureExports };
  }

  let lastId = 0;
  function request(change: Partial<ExportRequest> = {}): ExportRequest {
    return {
      exportId: String(++lastId),
      format: "png",
      depth: 8,
      quality: 90,
      layout: { width: 10, height: 10, base: [255, 255, 255], panels: [] },
      originals: [original],
      picturesInUse: [],
      defaultName: "figure.png",
      ...change,
    };
  }

  const target = () => path.join(out, "figure.png");

  function options(change: Partial<StartOptions> = {}): StartOptions {
    return {
      pickPath: () => Promise.resolve({ canceled: false, filePath: target() }),
      onProgress: () => {},
      ...change,
    };
  }

  async function started(
    figureExports: ReturnType<typeof createExports>,
    opts = options(),
  ): Promise<string> {
    const own = request();
    const result = await figureExports.start(own, opts);
    if (!result.ok) throw new Error(result.reason);
    return own.exportId;
  }

  const files = async () => [await readdir(out), await readdir(temp)];

  it("gives the file its name only once it is complete", async () => {
    const { child, figureExports } = setUp();
    const onProgress = vi.fn();
    const id = await started(figureExports, options({ onProgress }));
    child.say({ kind: "progress", share: 0.4 });
    expect(onProgress).toHaveBeenCalledWith(id, 0.4);
    expect(await readdir(out)).toEqual([path.basename(child.job.outPath)]);
    expect(child.job.outPath).not.toBe(target());
    expect(figureExports.hasFiles()).toBe(true);

    expect(await figureExports.finish(id)).toEqual({
      ok: true,
      filePath: target(),
      bytesWritten: "finished".length,
    });
    expect(await readFile(target(), "utf8")).toBe("finished");
    expect(await files()).toEqual([["figure.png"], []]);
    expect(child.killed).toBe(true);
    expect(figureExports.hasFiles()).toBe(false);
  });

  it("refuses a second export until the first is over (B20)", async () => {
    const { figureExports } = setUp();
    const busy = { ok: false, reason: "busy" };
    let choose: (r: { canceled: boolean; filePath: string }) => void = () => {};
    const own = request();
    const first = figureExports.start(
      own,
      options({
        pickPath: () =>
          new Promise((resolve) => {
            choose = resolve;
          }),
      }),
    );
    // Already while the first one's dialog is open.
    expect(await figureExports.start(request(), options())).toEqual(busy);
    await vi.waitFor(() => {
      choose({ canceled: false, filePath: target() });
      expect(figureExports.hasFiles()).toBe(true);
    });
    const result = await first;
    if (!result.ok) throw new Error(result.reason);
    expect(await figureExports.start(request(), options())).toEqual(busy);
    await figureExports.finish(own.exportId);
    await started(figureExports);
  });

  it("leaves no file after Cancel, and frees the slot (B14, B20)", async () => {
    const { child, figureExports } = setUp();
    child.answers = false;
    const id = await started(figureExports);
    const overlay = figureExports.addOverlay(id, {
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      rgba: new Uint8Array(4),
    });
    const finished = figureExports.finish(id);
    await figureExports.cancel(id);
    expect(child.killed).toBe(true);
    expect(await overlay).toBe(false);
    expect(await finished).toEqual({ ok: false, reason: "canceled" });
    expect(await files()).toEqual([[], []]);
    await started(figureExports);
  });

  it("is cancelled only when the files it was preparing are gone", async () => {
    const { fork, figureExports } = setUp();
    const hadFiles: boolean[] = [];
    let canceled: Promise<void> = Promise.resolve();
    // The second check is the last step before the files are made, and those
    // take several turns of the event loop.
    probe.mockResolvedValueOnce(HEADER).mockImplementationOnce(() => {
      setImmediate(() => {
        hadFiles.push(figureExports.hasFiles());
        canceled = figureExports.cancel().then(() => {
          hadFiles.push(figureExports.hasFiles());
        });
      });
      return Promise.resolve(HEADER);
    });
    expect(await figureExports.start(request(), options())).toEqual({
      ok: false,
      reason: "canceled",
    });
    await canceled;
    expect(hadFiles).toEqual([true, false]);
    expect(fork).not.toHaveBeenCalled();
    expect(await files()).toEqual([[], []]);
  });

  describe("on a drive that stops answering", () => {
    const never = () => new Promise<never>(() => {});
    afterEach(() => {
      vi.useRealTimers();
    });

    it.each(["its file can't be removed", "its process can't be ended"])(
      "is over soon after Cancel when %s",
      async (what) => {
        const { child, figureExports } = setUp(
          what.includes("file") ? { remove: never } : {},
        );
        if (what.includes("process")) child.kill = () => true;
        const id = await started(figureExports);
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        const canceled = figureExports.cancel(id);
        await vi.advanceTimersByTimeAsync(5_000);
        await canceled;
        expect(figureExports.hasFiles()).toBe(false);
        vi.useRealTimers();
        await started(figureExports);
      },
    );

    it("fails with the reason, not with one about the file", async () => {
      const silent = () => Promise.reject(new DriveSilentError());
      const result = {
        ok: false,
        reason: "failed",
        message: "the drive doesn't answer",
      };
      for (const call of ["findDestination", "writeNew"] as const) {
        const { figureExports } = setUp({ [call]: silent });
        expect(await figureExports.start(request(), options())).toEqual(result);
      }
      const { figureExports } = setUp({ replaceFile: silent });
      const id = await started(figureExports);
      expect(await figureExports.finish(id)).toEqual(result);
    });
  });

  it("does not cancel another export by an old id", async () => {
    const { child, figureExports } = setUp();
    await started(figureExports);
    await figureExports.cancel("old");
    expect(child.killed).toBe(false);
    await figureExports.cancel();
    expect(child.killed).toBe(true);
  });

  it("keeps the file that was there when the export fails", async () => {
    const { child, figureExports } = setUp();
    await writeFile(target(), "before");
    child.answers = false;
    const id = await started(figureExports);
    const finished = figureExports.finish(id);
    child.say({ kind: "failed", message: "the disk is full" });
    expect(await finished).toEqual({
      ok: false,
      reason: "failed",
      message: "the disk is full",
    });
    expect(await readFile(target(), "utf8")).toBe("before");
    expect(await files()).toEqual([["figure.png"], []]);
  });

  it.skipIf(process.platform === "win32")(
    "writes to the file behind a link, and keeps its permissions",
    async () => {
      const { figureExports } = setUp();
      const real = path.join(temp, "real.png");
      await writeFile(real, "before", { mode: 0o600 });
      await symlink(real, target());
      const id = await started(figureExports);
      expect(await figureExports.finish(id)).toMatchObject({
        ok: true,
        filePath: target(),
      });
      expect((await lstat(target())).isSymbolicLink()).toBe(true);
      expect(await readFile(real, "utf8")).toBe("finished");
      expect((await stat(real)).mode & 0o777).toBe(0o600);
      expect(await files()).toEqual([["figure.png"], ["real.png"]]);
    },
  );

  it("says at once that the file that is there can't be replaced", async () => {
    const { fork, figureExports } = setUp();
    await writeFile(target(), "before");
    await chmod(target(), 0o444);
    expect(await figureExports.start(request(), options())).toEqual({
      ok: false,
      reason: "failed",
      message: "figure.png can't be replaced",
    });
    expect(fork).not.toHaveBeenCalled();
    expect(await files()).toEqual([["figure.png"], []]);
  });

  it("says so too when that only shows in the end", async () => {
    const { figureExports } = setUp();
    const id = await started(figureExports);
    await mkdir(target());
    expect(await figureExports.finish(id)).toMatchObject({
      ok: false,
      message: "figure.png can't be replaced",
    });
    expect(await files()).toEqual([["figure.png"], []]);
  });

  it("asks for no path and starts nothing when an original changed", async () => {
    const { fork, figureExports } = setUp();
    const now = { ...HEADER, stamp: { ...HEADER.stamp, sample: "other" } };
    probe.mockResolvedValueOnce(now);
    const pickPath = vi.fn(options().pickPath);
    expect(
      await figureExports.start(request(), options({ pickPath })),
    ).toMatchObject({
      reason: "originals",
      missing: [],
      changed: [{ imageId: "a", header: now }],
    });
    expect(pickPath).not.toHaveBeenCalled();
    expect(fork).not.toHaveBeenCalled();
  });

  it("checks the originals again after the dialog", async () => {
    const { fork, figureExports } = setUp();
    const result = await figureExports.start(
      request(),
      options({
        pickPath: () => {
          probe.mockRejectedValueOnce(new ImageRefusedError("missing", "gone"));
          return Promise.resolve({ canceled: false, filePath: target() });
        },
      }),
    );
    expect(result).toMatchObject({ reason: "originals", missing: ["a"] });
    expect(fork).not.toHaveBeenCalled();
    expect(await files()).toEqual([[], []]);
  });

  it("starts nothing when the dialog is cancelled, or the window closes under it", async () => {
    const { fork, figureExports } = setUp();
    const canceled = { ok: false, reason: "canceled" };
    const none = () => Promise.resolve({ canceled: true, filePath: undefined });
    expect(
      await figureExports.start(request(), options({ pickPath: none })),
    ).toEqual(canceled);
    const closing = async () => {
      await figureExports.cancel();
      return { canceled: false, filePath: target() };
    };
    expect(
      await figureExports.start(request(), options({ pickPath: closing })),
    ).toEqual(canceled);
    expect(fork).not.toHaveBeenCalled();
    expect(await files()).toEqual([[], []]);
  });

  it("asks for no path once its tab has cancelled it during the checks (B20)", async () => {
    const { figureExports } = setUp();
    const pickPath = vi.fn(options().pickPath);
    const own = request();
    const result = figureExports.start(own, options({ pickPath }));
    await figureExports.cancel(own.exportId);
    expect(await result).toEqual({ ok: false, reason: "canceled" });
    expect(pickPath).not.toHaveBeenCalled();
    await started(figureExports);
  });

  it("does not report a missing original to a tab that has cancelled", async () => {
    const { figureExports } = setUp();
    await rm(original.filePath);
    const own = request();
    const result = figureExports.start(own, options());
    await figureExports.cancel(own.exportId);
    expect(await result).toEqual({ ok: false, reason: "canceled" });
  });

  it("keeps the renderer's id out of the file names", async () => {
    const { child, figureExports } = setUp();
    const own = request({ exportId: "../../elsewhere" });
    await figureExports.start(own, options());
    expect(path.dirname(child.job.outPath)).toBe(out);
    await figureExports.cancel(own.exportId);
  });

  it("asks for no path once the page that started it is gone", async () => {
    const { figureExports } = setUp();
    const pickPath = vi.fn(options().pickPath);
    const result = figureExports.start(request(), options({ pickPath }));
    await figureExports.cancel();
    expect(await result).toEqual({ ok: false, reason: "canceled" });
    expect(pickPath).not.toHaveBeenCalled();
  });

  it("makes no file once cancelled, which quitting would not wait for", async () => {
    const { figureExports } = setUp();
    const pickPath = async () => {
      await figureExports.cancel();
      // Making a file here would fail, and so give another result.
      return { canceled: false, filePath: path.join(out, "no/a.png") };
    };
    expect(await figureExports.start(request(), options({ pickPath }))).toEqual(
      { ok: false, reason: "canceled" },
    );
  });

  it.each([
    ["another extension", () => path.join(out, "figure.txt"), /end in \.png/],
    [
      "a folder that is gone",
      () => path.join(out, "no/a.png"),
      /^the folder or its drive is gone$/,
    ],
  ])("says what is wrong with %s", async (_name, filePath, message) => {
    const { fork, figureExports } = setUp();
    const pickPath = () =>
      Promise.resolve({ canceled: false, filePath: filePath() });
    expect(
      await figureExports.start(request(), options({ pickPath })),
    ).toMatchObject({
      reason: "failed",
      message: expect.stringMatching(message) as string,
    });
    expect(fork).not.toHaveBeenCalled();
    await started(figureExports);
  });

  it.each([
    ["EACCES", "the folder can't be written to"],
    ["ENOSPC", "the disk is full"],
  ])("names the reason of %s in the chosen folder", async (code, message) => {
    const writeNew = () => Promise.reject(Object.assign(new Error(), { code }));
    const { figureExports } = setUp({ writeNew });
    expect(await figureExports.start(request(), options())).toEqual({
      ok: false,
      reason: "failed",
      message,
    });
  });

  it("says that the folder is gone when it goes at the very end", async () => {
    const { child, figureExports } = setUp();
    const id = await started(figureExports);
    child.answers = false;
    const finished = figureExports.finish(id);
    await rm(out, { recursive: true });
    child.say({ kind: "done" });
    expect(await finished).toEqual({
      ok: false,
      reason: "failed",
      message: "the folder or its drive is gone",
    });
  });

  // The working file must not need a longer name than the finished one.
  it("writes a file with the longest name there is", async () => {
    const { figureExports } = setUp();
    const filePath = path.join(out, `${"n".repeat(200)}.png`);
    const long = path.join(out, `${"n".repeat(251)}.png`);
    const isWindows = process.platform === "win32";
    const pickPath = () =>
      Promise.resolve({
        canceled: false,
        // The whole path has a limit there.
        filePath: isWindows ? filePath.slice(0, 240) + ".png" : long,
      });
    const id = await started(figureExports, options({ pickPath }));
    expect(await figureExports.finish(id)).toMatchObject({ ok: true });
  });

  describe("over a picture of an open figure", () => {
    const refusal = {
      ok: false,
      reason: "failed",
      message: "figure.png is a picture of an open figure. Choose another name",
    };

    it("is refused, and leaves the picture alone", async () => {
      const { fork, figureExports } = setUp();
      await writeFile(target(), "picture");
      const own = request({ picturesInUse: [target()] });
      expect(await figureExports.start(own, options())).toEqual(refusal);
      expect(fork).not.toHaveBeenCalled();
      expect(await readFile(target(), "utf8")).toBe("picture");
      expect(await files()).toEqual([["figure.png"], []]);
    });

    it.skipIf(process.platform === "win32")(
      "is refused through a link as well",
      async () => {
        const { figureExports } = setUp();
        const real = path.join(out, "real.png");
        await writeFile(real, "picture");
        await symlink(real, target());
        const own = request({ picturesInUse: [real] });
        expect(await figureExports.start(own, options())).toEqual(refusal);
      },
    );

    it("asks no server that may not be asked", async () => {
      const realPath = vi.fn(onDisk.realPath);
      const { figureExports } = setUp({ realPath }, (file) =>
        file.startsWith("//evil") ? "evil" : null,
      );
      const own = request({ picturesInUse: ["//evil/share/a.png"] });
      expect(await figureExports.start(own, options())).toEqual({ ok: true });
      expect(realPath).not.toHaveBeenCalledWith("//evil/share/a.png");
    });
  });

  it("stops at the end for an original that changed meanwhile", async () => {
    const { figureExports } = setUp();
    await writeFile(target(), "before");
    const id = await started(figureExports);
    const now = { ...HEADER, stamp: { ...HEADER.stamp, sample: "other" } };
    probe.mockResolvedValueOnce(now);
    expect(await figureExports.finish(id)).toEqual({
      ok: false,
      reason: "originals",
      missing: [],
      changed: [{ imageId: "a", header: now }],
    });
    expect(await readFile(target(), "utf8")).toBe("before");
    expect(await files()).toEqual([["figure.png"], []]);
  });

  it("replaces nothing after a Cancel at the very end", async () => {
    let cancel: () => Promise<void> = () => Promise.resolve();
    const stat: Disk["stat"] = async (file) => {
      const found = await onDisk.stat(file);
      void cancel();
      return found;
    };
    const { figureExports } = setUp({ stat });
    await writeFile(target(), "before");
    const id = await started(figureExports);
    cancel = () => figureExports.cancel(id);
    expect(await figureExports.finish(id)).toEqual({
      ok: false,
      reason: "canceled",
    });
    expect(await readFile(target(), "utf8")).toBe("before");
  });

  it("lets a replacement end that has begun before a Cancel", async () => {
    let cancel: () => Promise<void> = () => Promise.resolve();
    const replaceFile: Disk["replaceFile"] = async (from, to) => {
      void cancel();
      await new Promise((done) => setTimeout(done, 50));
      await onDisk.replaceFile(from, to);
    };
    const { figureExports } = setUp({ replaceFile });
    const id = await started(figureExports);
    cancel = () => figureExports.cancel(id);
    expect(await figureExports.finish(id)).toMatchObject({ ok: true });
    expect(await files()).toEqual([["figure.png"], []]);
  });
});
