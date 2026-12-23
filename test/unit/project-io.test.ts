import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  mkdtemp,
  writeFile,
  rm,
  readFile,
  mkdir,
  rename,
  stat,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import type { ImageHeader } from "../../src/preload/api";
import { probeImage } from "../../src/main/images/read-image";
import {
  saveProjectToPath,
  loadProjectFromPath,
  saveProject,
} from "../../src/main/project-io";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import type { MosaicFile } from "../../src/renderer/model/schema";
import { toMosaicFile } from "../../src/renderer/model/serialize";
import { projectStateFrom } from "../../src/renderer/state/load-project";

const CANVAS = { widthPx: 800, heightPx: 600, background: "#FFFFFF" };
const HEADER: ImageHeader = { width: 3, height: 2, bitDepth: 8, pages: 1 };

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "mosaic-io-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("saveProjectToPath", () => {
  it("writes JSON with .mosaic extension; refuses other extensions", async () => {
    const target = path.join(dir, "fig.mosaic");
    const file = toMosaicFile({
      state: initialFigureState(),
      canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
      mosaicPath: target,
      appVersion: "0.1.0",
      now: () => "2026-05-02T10:00:00Z",
    });
    await saveProjectToPath(target, file);
    const text = await readFile(target, "utf8");
    const parsed = JSON.parse(text) as { schemaVersion: number };
    expect(parsed.schemaVersion).toBe(5);

    await expect(
      saveProjectToPath(path.join(dir, "fig.json"), file),
    ).rejects.toThrow(/extension/);
  });

  it("leaves the previous good file intact when the write fails (atomic replace)", async () => {
    const target = path.join(dir, "fig.mosaic");
    // A previous good save the user must not lose.
    const original = '{"schemaVersion":5,"good":true}';
    await writeFile(target, original, "utf8");

    // Force writeFile(`${target}.tmp`) to fail: make the temp path a directory,
    // so the write hits EISDIR before any rename could touch the target.
    await mkdir(`${target}.tmp`);

    const file = toMosaicFile({
      state: initialFigureState(),
      canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
      mosaicPath: target,
      appVersion: "0.1.0",
      now: () => "2026-05-02T10:00:00Z",
    });
    await expect(saveProjectToPath(target, file)).rejects.toThrow();

    // The original file is byte-for-byte untouched.
    expect(await readFile(target, "utf8")).toBe(original);
  });

  it("does not leave a stray .tmp behind on a successful save", async () => {
    const target = path.join(dir, "fig.mosaic");
    const file = toMosaicFile({
      state: initialFigureState(),
      canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
      mosaicPath: target,
      appVersion: "0.1.0",
      now: () => "2026-05-02T10:00:00Z",
    });
    await saveProjectToPath(target, file);
    await expect(stat(`${target}.tmp`)).rejects.toThrow();
  });
});

describe("loadProjectFromPath", () => {
  function poolItem(name: string): ImagePoolItem {
    return {
      id: name,
      filename: name,
      filePath: path.join(dir, name),
      mime: "image/png",
      width: 1,
      height: 1,
      bitDepth: 8,
    };
  }

  function fileWith(pool: ImagePoolItem[], mosaicPath: string): MosaicFile {
    return toMosaicFile({
      state: { ...initialFigureState(), pool },
      canvas: CANVAS,
      mosaicPath,
      appVersion: "0.1.0",
    });
  }

  /** Through main and the renderer, as Open does. */
  async function open(filePath: string) {
    const r = await loadProjectFromPath(filePath, probeImage);
    if (!r.ok) throw new Error(r.error);
    return projectStateFrom({ ...r, filePath });
  }

  it("reads + validates the file and resolves images by relPath then filePath", async () => {
    // Set up: save an image and a project that references it relatively.
    const imgRel = "./img.png";
    const imgAbs = path.join(dir, "img.png");
    await writeFile(imgAbs, Buffer.from([0x89]));

    const target = path.join(dir, "fig.mosaic");
    const stateWithImg = {
      ...initialFigureState(),
      pool: [
        {
          id: "img1",
          filename: "img.png",
          filePath: imgAbs,
          mime: "image/png" as const,
          width: 1,
          height: 1,
          bitDepth: 8 as const,
        },
      ],
    };
    const file = toMosaicFile({
      state: stateWithImg,
      canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
      mosaicPath: target,
      appVersion: "0.1.0",
      now: () => "2026-05-02T10:00:00Z",
    });
    expect(file.state.pool[0]!.relPath).toBe(imgRel);
    await saveProjectToPath(target, file);

    const r = await loadProjectFromPath(target, () => Promise.resolve(HEADER));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.file.schemaVersion).toBe(5);
    expect(r.images).toEqual([
      { imageId: "img1", filePath: imgAbs, mime: "image/png", header: HEADER },
    ]);
    expect(r.missing).toHaveLength(0);
  });

  it("flags missing images instead of crashing", async () => {
    const target = path.join(dir, "fig.mosaic");
    const ghostAbs = path.join(dir, "ghost.png");
    const stateWithImg = {
      ...initialFigureState(),
      pool: [
        {
          id: "ghost",
          filename: "ghost.png",
          filePath: ghostAbs,
          mime: "image/png" as const,
          width: 1,
          height: 1,
          bitDepth: 8 as const,
        },
      ],
    };
    const file = toMosaicFile({
      state: stateWithImg,
      canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
      mosaicPath: target,
      appVersion: "0.1.0",
      now: () => "2026-05-02T10:00:00Z",
    });
    await saveProjectToPath(target, file);

    const r = await loadProjectFromPath(target, probeImage);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.images).toHaveLength(0);
    expect(r.missing).toHaveLength(1);
    expect(r.missing[0]!.imageId).toBe("ghost");
    expect(r.missing[0]!.filename).toBe("ghost.png");
    expect(r.missing[0]!.attemptedPaths.length).toBeGreaterThanOrEqual(1);
  });

  it("returns ok:false on schema validation failure", async () => {
    const target = path.join(dir, "fig.mosaic");
    await writeFile(target, JSON.stringify({ not: "valid" }));
    const r = await loadProjectFromPath(target, probeImage);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain("schemaVersion");
  });

  it("asks for every header at once and keeps the pool's order; one that can't be read stays, without a header (B19)", async () => {
    const names = ["a.png", "gone.png", "bad.png", "c.png"];
    for (const name of names) {
      if (name !== "gone.png") await writeFile(path.join(dir, name), "");
    }
    const target = path.join(dir, "fig.mosaic");
    await saveProjectToPath(target, fileWith(names.map(poolItem), target));

    const asked = new Map<string, (header: ImageHeader | Error) => void>();
    const loading = loadProjectFromPath(
      target,
      (filePath) =>
        new Promise((resolve, reject) =>
          asked.set(path.basename(filePath), (answer) =>
            answer instanceof Error ? reject(answer) : resolve(answer),
          ),
        ),
    );
    await vi.waitFor(() => expect(asked.size).toBe(3));
    asked.get("c.png")!({ ...HEADER, width: 3 });
    asked.get("bad.png")!(new Error("the file is damaged"));
    asked.get("a.png")!({ ...HEADER, width: 1 });

    const r = await loading;
    if (!r.ok) throw new Error(r.error);
    expect(r.images.map((img) => [img.imageId, img.header?.width])).toEqual([
      ["a.png", 1],
      ["bad.png", undefined],
      ["c.png", 3],
    ]);
    expect(r.missing.map((m) => m.imageId)).toEqual(["gone.png"]);
  });

  it("opens a project moved together with its image, and saving it again writes the new place (B17)", async () => {
    const before = path.join(dir, "before");
    const after = path.join(dir, "after");
    const writeImage = (width: number) =>
      sharp({ create: { width, height: 20, channels: 3, background: "#369" } })
        .tiff({ compression: "lzw" })
        .toFile(path.join(before, "cells.tif"));
    const save = (state: FigureState, folder: string) => {
      const filePath = path.join(folder, "fig.mosaic");
      const file = toMosaicFile({
        state,
        canvas: CANVAS,
        mosaicPath: filePath,
        appVersion: "0.1.0",
      });
      return saveProject(
        { file, defaultName: "fig.mosaic", filePath },
        vi.fn(),
      );
    };
    await mkdir(before);
    await writeImage(30);
    const item: ImagePoolItem = {
      ...poolItem("cells.tif"),
      filePath: path.join(before, "cells.tif"),
      mime: "image/tiff",
      width: 30,
      height: 20,
    };
    await save({ ...initialFigureState(), pool: [item] }, before);

    await rename(before, after);
    // Another image has taken the old place. The one that moved along counts.
    await mkdir(before);
    await writeImage(5);

    const { state, changedSize } = await open(path.join(after, "fig.mosaic"));
    const moved = path.join(after, "cells.tif");
    expect(state.pool).toEqual([{ ...item, filePath: moved }]);
    expect(changedSize).toEqual([]);

    await save(state, after);
    const written = await readFile(path.join(after, "fig.mosaic"), "utf8");
    expect((JSON.parse(written) as MosaicFile).state.pool).toEqual([
      { ...item, filePath: moved, relPath: "./cells.tif" },
    ]);
  });

  it.each([1, 2, 3, 5])(
    "opens a format %i file as the same figure, and ignores an image's hash (B-keep5)",
    async (schemaVersion) => {
      await sharp({
        create: { width: 30, height: 20, channels: 3, background: "#369" },
      }).toFile(path.join(dir, "a.png"));
      const saved: FigureState = {
        ...initialFigureState(),
        pool: [{ ...poolItem("a.png"), width: 30, height: 20 }],
      };
      const panelId = saved.panels[0]!.id;
      saved.letterOverrides = { [panelId]: { text: "x" } };

      const target = path.join(dir, "fig.mosaic");
      const file = fileWith(saved.pool, target);
      const { layout, letterPattern, ...common } = saved;
      const pool = file.state.pool.map((p) => ({ ...p, sha256: "deadbeef" }));
      const state = {
        ...common,
        pool,
        ...(schemaVersion < 3
          ? { letterOverrides: { [panelId]: "x" } }
          : { letterPattern }),
        ...(schemaVersion === 5 ? { layout } : {}),
      };
      await writeFile(
        target,
        JSON.stringify({ ...file, schemaVersion, state }),
      );

      expect((await open(target)).state).toEqual(saved);
    },
  );
});

describe("saveProject", () => {
  function fileWithImage(imgAbs: string, mosaicPath: string) {
    return toMosaicFile({
      state: {
        ...initialFigureState(),
        pool: [
          {
            id: "img1",
            filename: "img.png",
            filePath: imgAbs,
            mime: "image/png" as const,
            width: 1,
            height: 1,
            bitDepth: 8 as const,
          },
        ],
      },
      canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
      mosaicPath,
      appVersion: "0.1.0",
    });
  }

  it("writes straight to a known filePath without asking for one (D14)", async () => {
    const target = path.join(dir, "fig.mosaic");
    const pick = vi.fn();
    const r = await saveProject(
      {
        file: fileWithImage(path.join(dir, "img.png"), target),
        defaultName: "fig.mosaic",
        filePath: target,
      },
      pick,
    );
    expect(r).toEqual({ ok: true, filePath: target });
    expect(pick).not.toHaveBeenCalled();
    await stat(target);
  });

  it("asks for a path when none is known, and a cancel writes nothing", async () => {
    const pick = vi.fn(() => Promise.resolve({ canceled: true }));
    const r = await saveProject(
      {
        file: fileWithImage("/x/img.png", "Untitled.mosaic"),
        defaultName: "Untitled.mosaic",
      },
      pick,
    );
    expect(pick).toHaveBeenCalledWith("Untitled.mosaic");
    expect(r).toEqual({ ok: false, reason: "canceled" });
  });

  it("stores relPath against the path actually written, not the one serialized for", async () => {
    const sub = path.join(dir, "sub");
    await mkdir(sub);
    const picked = path.join(sub, "copy.mosaic");
    const r = await saveProject(
      {
        // Serialized for the tab's old location; the picker chose another.
        file: fileWithImage(
          path.join(dir, "img.png"),
          path.join(dir, "fig.mosaic"),
        ),
        defaultName: "fig.mosaic",
      },
      () => Promise.resolve({ canceled: false, filePath: picked }),
    );
    expect(r).toEqual({ ok: true, filePath: picked });
    const written = JSON.parse(await readFile(picked, "utf8")) as {
      state: { pool: { relPath?: string }[] };
    };
    expect(written.state.pool[0]!.relPath).toBe("../img.png");
  });

  it("reports write-failed when the write throws", async () => {
    const r = await saveProject(
      {
        file: fileWithImage("/x/img.png", "a.mosaic"),
        defaultName: "a.mosaic",
        filePath: path.join(dir, "fig.json"),
      },
      vi.fn(),
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toBe("write-failed");
  });
});
