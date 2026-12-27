import { afterEach, describe, expect, it, vi } from "vitest";
import { writeFile } from "node:fs/promises";
import sharp from "sharp";
import { onDisk, type Disk } from "../../src/main/disk/disk";
import { DriveSilentError } from "../../src/main/disk/silent";
import { handleHelperRequest } from "../../src/main/images/helper-handler";
import {
  createImageHelper,
  loadPreview,
  loadWorkingCopy,
  type HelperProcess,
} from "../../src/main/images/helper-host";
import type {
  HelperRequest,
  HelperResponse,
} from "../../src/main/images/helper-protocol";
import { ImageRefusedError } from "../../src/main/images/refused";
import type { ImageHeader, WorkingCopyDto } from "../../src/preload/api";
import { tiffBytes } from "../helpers/tiff-bytes";
import { tempDir } from "../helpers/temp-dir";

const PNG = "image/png";
const TIFF = "image/tiff";
const STOPPED = "the image reader stopped unexpectedly";

/** A helper process the test answers for, and can kill. */
class FakeProcess implements HelperProcess {
  readonly got: HelperRequest[] = [];
  answer: (m: HelperResponse) => void = () => {};
  exit: () => void = () => {};
  killed = false;

  kill(): void {
    this.killed = true;
  }
  postMessage(m: HelperRequest): void {
    this.got.push(m);
  }
  onMessage(cb: (m: HelperResponse) => void): void {
    this.answer = cb;
  }
  onExit(cb: () => void): void {
    this.exit = cb;
  }

  /** The paths it was asked for, in order. */
  paths(): string[] {
    return this.got.map((m) => m.filePath);
  }
  finish(index: number, result: ImageHeader | WorkingCopyDto): void {
    this.answer({ id: this.got[index]!.id, ok: true, result });
  }
}

function withFakes(bytes = 1) {
  const started: FakeProcess[] = [];
  const stat = vi.fn<Disk["stat"]>(() =>
    Promise.resolve({ kind: "file", bytes, mtimeMs: 1 }),
  );
  const helper = createImageHelper(() => {
    const next = new FakeProcess();
    started.push(next);
    return next;
  }, stat);
  return { helper, started, stat };
}

function header(width: number): ImageHeader {
  const stamp = { bytes: 1, mtimeMs: 1 };
  return { width, height: 1, bitDepth: 8, pages: 1, stamp };
}

const COPY: WorkingCopyDto = {
  width: 1,
  height: 1,
  rgba: new Uint8Array(4),
  header: header(1),
};

/** Lets everything that is ready to run do so. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

async function refusal(promise: Promise<unknown>) {
  const err: unknown = await promise.then(
    () => "not refused",
    (e: unknown) => e,
  );
  return err instanceof ImageRefusedError
    ? { code: err.code, reason: err.reason }
    : err;
}

describe("createImageHelper", () => {
  it("asks for one image at a time, in order, and gives each its own result", async () => {
    const { helper, started } = withFakes();
    expect(started).toHaveLength(0);

    const a = helper.probe("a.png", PNG);
    const b = helper.loadCopy("b.tif", TIFF);
    const c = helper.probe("c.png", PNG);
    await settle();
    const [only] = started;
    expect(only!.paths()).toEqual(["a.png"]);

    only!.finish(0, header(10));
    await settle();
    expect(only!.paths()).toEqual(["a.png", "b.tif"]);

    only!.finish(1, COPY);
    await settle();
    expect(only!.paths()).toEqual(["a.png", "b.tif", "c.png"]);

    only!.finish(2, header(30));
    expect(await Promise.all([a, b, c])).toEqual([
      header(10),
      COPY,
      header(30),
    ]);
    expect(only!.got.map((m) => m.kind)).toEqual(["probe", "copy", "probe"]);
    expect(started).toHaveLength(1);
  });

  it("asks a new helper once more for what a dead one was working on", async () => {
    const { helper, started } = withFakes();
    const a = helper.probe("a.png", PNG);
    await settle();
    started[0]!.exit();
    await settle();
    // The dead helper's answer was still on its way.
    started[0]!.finish(0, header(10));
    started[1]!.finish(0, header(20));
    expect(await a).toEqual(header(20));
  });

  it("fails only the image that two helpers died of", async () => {
    const { helper, started } = withFakes();
    const a = refusal(helper.probe("a.png", PNG));
    const b = helper.probe("b.png", PNG);
    const c = helper.probe("c.png", PNG);
    await settle();
    started[0]!.exit();
    await settle();
    started[1]!.exit();
    expect(await a).toEqual({ code: "unread", reason: STOPPED });

    await settle();
    expect(started).toHaveLength(3);
    started[2]!.finish(0, header(20));
    await settle();
    started[2]!.finish(1, header(30));
    expect(await Promise.all([b, c])).toEqual([header(20), header(30)]);
    expect(started[2]!.paths()).toEqual(["b.png", "c.png"]);
  });

  it("never asks for a file whose drive doesn't answer, or for what is no file", async () => {
    const { helper, started, stat } = withFakes();
    stat.mockRejectedValueOnce(new DriveSilentError());
    expect(await refusal(helper.probe("dead.png", PNG))).toEqual({
      code: "unread",
      reason: "the drive doesn't answer",
    });
    stat.mockResolvedValueOnce({ kind: "other", bytes: 0, mtimeMs: 1 });
    expect(await refusal(helper.loadCopy("pipe.tif", TIFF))).toEqual({
      code: "refused",
      reason: "it is not a file",
    });
    expect(started).toHaveLength(0);
  });

  it("starts a new helper after one that died with nothing to do", async () => {
    const { helper, started } = withFakes();
    const a = helper.probe("a.png", PNG);
    await settle();
    started[0]!.finish(0, header(10));
    await a;
    started[0]!.exit();

    const b = helper.probe("b.png", PNG);
    await settle();
    expect(started).toHaveLength(2);
    started[1]!.finish(0, header(20));
    expect(await b).toEqual(header(20));
  });

  it("fails a request whose helper can't start, and tries again for the next", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const working = new FakeProcess();
    const fail = (): never => {
      throw new Error("no such file");
    };
    const fork = vi
      .fn<() => HelperProcess>()
      .mockImplementationOnce(fail)
      .mockImplementationOnce(fail)
      .mockReturnValue(working);
    const helper = createImageHelper(fork, withFakes().stat);
    const a = refusal(helper.probe("a.png", PNG));
    const b = helper.probe("b.png", PNG);
    expect(await a).toEqual({ code: "unread", reason: STOPPED });
    await settle();
    working.finish(0, header(20));
    expect(await b).toEqual(header(20));
    logged.mockRestore();
  });
});

describe("a file that never finishes reading", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is given up, and the next one gets a new helper", async () => {
    vi.useFakeTimers();
    const { helper, started } = withFakes();
    const stuck = refusal(helper.probe("stuck.tif", TIFF));
    const good = helper.probe("good.png", PNG);
    await vi.advanceTimersByTimeAsync(61_000);
    expect(await stuck).toEqual({
      code: "unread",
      reason: "it took too long to read",
    });
    expect(started[0]!.killed).toBe(true);
    // Its end says nothing about the one that runs now.
    started[0]!.exit();
    expect(started[1]!.paths()).toEqual(["good.png"]);
    started[1]!.finish(0, header(20));
    expect(await good).toEqual(header(20));
  });

  it("has more time the larger it is", async () => {
    vi.useFakeTimers();
    const { helper, started } = withFakes(400e6);
    const copy = helper.loadCopy("large.tif", TIFF);
    await vi.advanceTimersByTimeAsync(200_000);
    expect(started[0]!.killed).toBe(false);
    started[0]!.finish(0, COPY);
    expect(await copy).toEqual(COPY);
  });
});

it("a preview process that dies leaves an import in the other one alone", async () => {
  const importing = withFakes();
  const previewing = withFakes();
  const probed = importing.helper.probe("a.png", PNG);
  const preview = loadPreview(previewing.helper, "b.png", PNG, 112);
  await settle();
  previewing.started[0]!.exit();
  await settle();
  previewing.started[1]!.exit();
  expect(await preview).toEqual({
    ok: false,
    reason: "unreadable",
    message: STOPPED,
  });
  importing.started[0]!.finish(0, header(10));
  expect(await probed).toEqual(header(10));
});

describe("with the real reader behind it", () => {
  const inDir = tempDir("image-helper");

  /** Copies every message, as `postMessage` does between processes. */
  const helper = createImageHelper(
    () => {
      let answer: (m: HelperResponse) => void = () => {};
      return {
        postMessage: (m) =>
          void handleHelperRequest(structuredClone(m)).then((response) =>
            answer(structuredClone(response)),
          ),
        onMessage: (cb) => {
          answer = cb;
        },
        onExit: () => {},
        kill: () => {},
      };
    },
    (file) => onDisk.stat(file),
  );

  async function depth32(): Promise<string> {
    const file = inDir("depth32.tif");
    const pixels = new Uint8Array(4 * 4 * 4);
    await writeFile(
      file,
      tiffBytes({ width: 4, height: 4, bitsPerSample: 32, pixels }),
    );
    return file;
  }

  it("answers with the header, the copy and the preview", async () => {
    const file = inDir("wide.png");
    await sharp({
      create: { width: 3000, height: 30, channels: 3, background: "red" },
    }).toFile(file);
    expect(await helper.probe(file, PNG)).toMatchObject({
      width: 3000,
      height: 30,
      bitDepth: 8,
      pages: 1,
    });
    const copy = await helper.loadCopy(file, PNG);
    expect([copy.width, copy.height]).toEqual([2048, 20]);
    expect([...copy.rgba.subarray(0, 4)]).toEqual([255, 0, 0, 255]);

    const result = await loadPreview(helper, file, PNG, 480);
    if (!result.ok) throw new Error(result.message);
    const { width, height, webp } = result.preview;
    expect([width, height]).toEqual([3000, 30]);
    // 480 / 3000 of 30 is 4.8.
    expect(await sharp(webp).metadata()).toMatchObject({
      format: "webp",
      width: 480,
      height: 5,
    });
  });

  it("brings a refusal back with its code and reason", async () => {
    const unsupported = {
      code: "refused",
      reason: "32-bit images are not supported",
    };
    expect(await refusal(helper.probe(await depth32(), TIFF))).toEqual(
      unsupported,
    );
    expect(await refusal(helper.loadCopy(inDir("gone.png"), PNG))).toEqual({
      code: "missing",
      reason: "the file is missing",
    });
  });

  it("tells the renderer a missing file from an unreadable one", async () => {
    const gone = inDir("gone.png");
    const missing = {
      ok: false,
      reason: "missing",
      message: "the file is missing",
    };
    expect(await loadWorkingCopy(helper, gone, PNG)).toEqual(missing);
    expect(await loadPreview(helper, gone, PNG, 112)).toEqual(missing);
    const unreadable = {
      ok: false,
      reason: "unreadable",
      message: "32-bit images are not supported",
    };
    const deep = await depth32();
    expect(await loadWorkingCopy(helper, deep, TIFF)).toEqual(unreadable);
    expect(await loadPreview(helper, deep, TIFF, 112)).toEqual(unreadable);
  });
});
