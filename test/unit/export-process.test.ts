import { beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { inflateSync } from "node:zlib";
import sharp from "sharp";
import {
  runExportProcess,
  type ExportProcess,
} from "../../src/main/export/export-host";
import type {
  ExportCommand,
  ExportJob,
  ExportReport,
} from "../../src/main/export/export-protocol";
import { FigureFile } from "../../src/main/export/figure-file";
import { createExportRun } from "../../src/main/export/run-export";
import type {
  ExportFormat,
  ExportOverlay,
  ExportPicture,
} from "../../src/preload/api";
import { pixelsOf } from "../helpers/image-pixels";
import { tempDir } from "../helpers/temp-dir";

const OVERLAY: ExportOverlay = {
  x: 0,
  y: 0,
  width: 1,
  height: 1,
  rgba: Uint8Array.of(0, 0, 0, 255),
};

const inDir = tempDir("export-process");
let job: ExportJob;

function picture(name: string, x: number): ExportPicture {
  const place = { x, y: 0, width: 10, height: 10 };
  return {
    kind: "picture",
    filePath: inDir(name),
    mime: "image/png",
    clip: place,
    target: place,
    crop: null,
    rotation: 0,
    flipH: false,
    flipV: false,
  };
}

beforeEach(async () => {
  const scratchDir = inDir("scratch");
  await rm(scratchDir, { recursive: true, force: true });
  await mkdir(scratchDir);
  await sharp({
    create: { width: 10, height: 10, channels: 3, background: "#FF0000" },
  })
    .png()
    .toFile(inDir("red.png"));
  job = {
    format: "tiff",
    depth: 8,
    quality: 90,
    layout: {
      width: 20,
      height: 10,
      base: [255, 255, 255],
      panels: [picture("red.png", 0)],
    },
    outPath: inDir("out.partial"),
    scratchDir,
  };
});

describe("runExportProcess", () => {
  /** A process the test answers for, and can end. */
  function withFake() {
    const got: ExportCommand[] = [];
    let answer: (r: ExportReport) => void = () => {};
    let exit: () => void = () => {};
    let spawn: () => void = () => {};
    const kill = vi.fn(() => true);
    const progress: number[] = [];
    const running = runExportProcess(
      () => ({
        postMessage: (c) => got.push(c),
        onMessage: (cb) => {
          answer = cb;
        },
        onExit: (cb) => {
          exit = cb;
        },
        onSpawn: (cb) => {
          spawn = cb;
        },
        kill,
      }),
      job,
      (share) => progress.push(share),
    );
    return {
      running,
      got,
      progress,
      kill,
      answer: (r: ExportReport) => answer(r),
      exit: () => exit(),
      spawn: () => spawn(),
    };
  }

  it("starts at once and answers each question when its turn is done", async () => {
    const fake = withFake();
    expect(fake.got).toEqual([{ kind: "start", job }]);
    let painted = false;
    const overlay = fake.running.addOverlay(OVERLAY).then(() => {
      painted = true;
    });
    // The pictures: not yet the overlay.
    fake.answer({ kind: "done" });
    await Promise.resolve();
    expect(painted).toBe(false);
    fake.answer({ kind: "progress", share: 0.5 });
    fake.answer({ kind: "done" });
    await overlay;
    expect(fake.progress).toEqual([0.5]);
    const finished = fake.running.finish();
    fake.answer({ kind: "done" });
    await finished;
    expect(fake.got.map((c) => c.kind)).toEqual(["start", "overlay", "finish"]);
  });

  it("gives a failure as the answer to this and every later question", async () => {
    const fake = withFake();
    const overlay = fake.running.addOverlay(OVERLAY);
    fake.answer({ kind: "failed", message: "the disk is full" });
    fake.exit();
    await expect(overlay).rejects.toThrow("the disk is full");
    await expect(fake.running.finish()).rejects.toThrow("the disk is full");
  });

  it("fails when the process dies by itself", async () => {
    const fake = withFake();
    const finished = fake.running.finish();
    fake.exit();
    await expect(finished).rejects.toThrow("the export stopped unexpectedly");
  });

  it("is stopped only when the process is gone", async () => {
    const fake = withFake();
    let stopped = false;
    const stop = fake.running.stop().then(() => {
      stopped = true;
    });
    expect(fake.kill).toHaveBeenCalledOnce();
    await new Promise((resolve) => setImmediate(resolve));
    expect(stopped).toBe(false);
    fake.exit();
    await stop;
  });

  it("ends a process that was still starting when it was stopped", async () => {
    const fake = withFake();
    fake.kill.mockReturnValueOnce(false);
    const stop = fake.running.stop();
    fake.spawn();
    expect(fake.kill).toHaveBeenCalledTimes(2);
    fake.exit();
    await stop;
  });
});

/** Copies every message, as `postMessage` does between processes. */
function realProcess(): ExportProcess {
  let answer: (r: ExportReport) => void = () => {};
  const run = createExportRun((r) => answer(structuredClone(r)));
  return {
    postMessage: (c) => void run(structuredClone(c)),
    onMessage: (cb) => {
      answer = cb;
    },
    onExit: () => {},
    onSpawn: () => {},
    kill: () => true,
  };
}

describe("with the real work behind it", () => {
  it.each<[ExportFormat, string]>([
    ["png", "png"],
    ["jpeg", "jpeg"],
    ["tiff", "tiff"],
  ])("writes a whole %s with the overlay on top", async (format, stored) => {
    job.format = format;
    job.quality = 100;
    const running = runExportProcess(realProcess, job, () => {});
    await running.addOverlay({
      x: 5,
      y: 0,
      width: 10,
      height: 10,
      rgba: new Uint8Array(400).fill(255),
    });
    await running.addOverlay({
      x: 12,
      y: 0,
      width: 8,
      height: 10,
      rgba: new Uint8Array(320).map((_, i) => (i % 4 === 3 ? 255 : 0)),
    });
    await running.finish();
    expect(await sharp(job.outPath).metadata()).toMatchObject({
      format: stored,
      width: 20,
      height: 10,
    });
    const { at } = await pixelsOf(job.outPath);
    const near = (x: number) => at(x, 5).map((v) => Math.round(v / 51) * 51);
    expect([near(2), near(8), near(17)]).toEqual([
      [255, 0, 0],
      [255, 255, 255],
      [0, 0, 0],
    ]);
  });

  // An empty panel of an old free layout can lie under a picture or over it.
  it.each([
    ["under", 0, [255, 0, 0]],
    ["over", 1, [1, 2, 3]],
  ])("paints a fill %s a picture, as listed", async (_name, at, overlap) => {
    job.layout.panels.splice(at, 0, {
      kind: "fill",
      clip: { x: 5, y: 0, width: 10, height: 10 },
      color: [1, 2, 3],
    });
    await runExportProcess(realProcess, job, () => {}).finish();
    const pixels = await pixelsOf(job.outPath);
    expect([2, 7, 12, 17].map((x) => pixels.at(x, 5))).toEqual([
      [255, 0, 0],
      overlap,
      [1, 2, 3],
      [255, 255, 255],
    ]);
  });

  it("counts painting and encoding as one", async () => {
    job.format = "png";
    // 60 MB, which is encoded in two blocks.
    job.layout = { ...job.layout, width: 5000, height: 4000 };
    const progress: number[] = [];
    await runExportProcess(realProcess, job, (s) => progress.push(s)).finish();
    expect(progress).toEqual([0.5, expect.closeTo(0.78, 1), 1]);
  });

  it("ends at 1 for a JPEG too, which is encoded in one go", async () => {
    job.format = "jpeg";
    const progress: number[] = [];
    await runExportProcess(realProcess, job, (s) => progress.push(s)).finish();
    expect(progress).toEqual([0.8, 1]);
  });

  it("counts the painting as done when every panel is off the figure", async () => {
    const off = picture("red.png", 0);
    off.clip = { x: 0, y: 0, width: 0, height: 0 };
    off.target = { ...off.target, x: -50 };
    job.layout.panels = [off];
    const progress: number[] = [];
    await runExportProcess(realProcess, job, (s) => progress.push(s)).finish();
    expect(progress).toEqual([1]);
  });

  it("writes a whole PDF with the overlay on top", async () => {
    job.format = "pdf";
    const running = runExportProcess(realProcess, job, () => {});
    const black = new Uint8Array(20 * 10 * 4).map((_, i) =>
      i % 4 === 3 ? 255 : 0,
    );
    await running.addOverlay({
      x: 0,
      y: 0,
      width: 20,
      height: 10,
      rgba: black,
    });
    await running.finish();
    const text = (await readFile(job.outPath)).toString("latin1");
    expect(text.startsWith("%PDF-")).toBe(true);
    expect(text).toContain("/Width 20 /Height 10");
    const [, image] = /\/Width[^]*?stream\n([^]*?)\nendstream/.exec(text)!;
    const rows = inflateSync(Buffer.from(image!, "latin1"));
    // Each row starts with its filter's number.
    expect([...rows.filter((_, i) => i % 61 !== 0)]).toEqual(
      new Array(20 * 10 * 3).fill(0),
    );
  });

  it("names the original it can't read", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    job.layout.panels.push(picture("gone.png", 10));
    const running = runExportProcess(realProcess, job, () => {});
    await expect(running.finish()).rejects.toThrow(
      "gone.png could not be opened: the file is missing",
    );
    logged.mockRestore();
  });

  it("says that the disk is full, also when a little is free", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const full = Object.assign(new Error("ENOSPC: no space left, write"), {
      code: "ENOSPC",
    });
    const write = vi
      .spyOn(FigureFile.prototype, "blend")
      .mockImplementation(() => {
        throw full;
      });
    const running = runExportProcess(realProcess, job, () => {});
    await expect(running.addOverlay(OVERLAY)).rejects.toThrow(
      /^the disk is full$/,
    );
    write.mockRestore();
    logged.mockRestore();
  });

  it("says that the folder is gone, without its working file's name", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    job.format = "png";
    job.outPath = inDir("pulled-out/mosaic-export.partial");
    const running = runExportProcess(realProcess, job, () => {});
    await expect(running.finish()).rejects.toThrow(
      /^the folder or its drive is gone$/,
    );
    logged.mockRestore();
  });

  it("keeps its working file out of the chosen folder, except for a TIFF", async () => {
    job.format = "png";
    const running = runExportProcess(realProcess, job, () => {});
    await rm(job.outPath, { force: true });
    await running.addOverlay(OVERLAY);
    expect(existsSync(job.outPath)).toBe(false);
    expect(existsSync(path.join(job.scratchDir, "figure.tif"))).toBe(true);
    await running.finish();
    expect(existsSync(job.outPath)).toBe(true);

    await rm(path.join(job.scratchDir, "figure.tif"));
    job.format = "tiff";
    await runExportProcess(realProcess, job, () => {}).finish();
    expect(await readdir(job.scratchDir)).toEqual([]);
  });
});
