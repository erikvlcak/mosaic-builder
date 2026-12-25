import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  copyFile,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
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
import type { FolderSet } from "../../src/renderer/model/folders";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import type { MosaicFile } from "../../src/renderer/model/schema";
import {
  foldersFrom,
  toMosaicFile,
  withRelPathsFor,
} from "../../src/renderer/model/serialize";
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
    const file = toMosaicFile({
      state: { ...initialFigureState(), pool },
      canvas: CANVAS,
      appVersion: "0.1.0",
    });
    return withRelPathsFor(file, mosaicPath);
  }

  /** Through main and the renderer, as Open does. */
  async function open(filePath: string) {
    const r = await loadProjectFromPath(filePath, probeImage);
    if (!r.ok) throw new Error(r.error);
    return {
      ...projectStateFrom({ ...r, filePath }),
      folders: foldersFrom(r.folders),
    };
  }

  /** Through main, as Save does. */
  async function saveWith(folders: FolderSet, filePath: string) {
    const file = toMosaicFile({
      state: initialFigureState(),
      canvas: CANVAS,
      appVersion: "0.1.0",
      folders,
    });
    await saveProject({ file, defaultName: "fig.mosaic", filePath }, vi.fn());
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
      appVersion: "0.1.0",
      now: () => "2026-05-02T10:00:00Z",
    });
    const withRel = withRelPathsFor(file, target);
    expect(withRel.state.pool[0]!.relPath).toBe(imgRel);
    await saveProjectToPath(target, withRel);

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

  it.each([
    ["beside", "fig.mosaic"],
    ["in", "images/fig.mosaic"],
    ["deep in", "images/day 1/fig.mosaic"],
  ])(
    "finds the open folder again after a move with a project %s it (B9)",
    async (_where, project) => {
      const before = path.join(dir, "before");
      const after = path.join(dir, "after");
      const foldersIn = (root: string): FolderSet => ({
        open: [path.join(root, "images")],
        expanded: [
          path.join(root, "images"),
          path.join(root, "images", "day 1"),
        ],
      });
      await mkdir(path.join(before, "images", "day 1"), { recursive: true });
      await saveWith(foldersIn(before), path.join(before, project));
      await rename(before, after);
      // The old place exists again. The folder that moved along counts.
      await mkdir(path.join(before, "images"), { recursive: true });

      const { folders } = await open(path.join(after, project));
      expect(folders).toEqual(foldersIn(after));
    },
  );

  it("keeps the saved path of an open folder that didn't move along, or is gone (B9)", async () => {
    const lab = path.join(dir, "lab");
    const other = path.join(dir, "other");
    await mkdir(path.join(lab, "images"), { recursive: true });
    await mkdir(other);
    const folders = {
      open: [path.join(lab, "images"), path.join(dir, "gone")],
      expanded: [path.join(dir, "gone")],
    };
    await saveWith(folders, path.join(lab, "fig.mosaic"));
    await rename(path.join(lab, "fig.mosaic"), path.join(other, "fig.mosaic"));
    // Something lies in the same place from here, but it is no folder.
    await writeFile(path.join(other, "images"), "");

    const opened = await open(path.join(other, "fig.mosaic"));
    expect(opened.folders).toEqual(folders);
  });

  it("finds the image folder of a project that moved out of it, or whose folder got a new name (B9)", async () => {
    const images = path.join(dir, "images");
    const desktop = path.join(dir, "desktop");
    await mkdir(images);
    await mkdir(desktop);
    const project = path.join(images, "fig.mosaic");
    await saveWith({ open: [images], expanded: [] }, project);
    await copyFile(project, path.join(desktop, "fig.mosaic"));
    const movedOut = await open(path.join(desktop, "fig.mosaic"));
    expect(movedOut.folders.open).toEqual([images]);

    const renamed = path.join(dir, "figure 1");
    await rename(images, renamed);
    const withNewName = await open(path.join(renamed, "fig.mosaic"));
    expect(withNewName.folders.open).toEqual([renamed]);
  });

  async function saveWithImage(folder: string, item: string, target: string) {
    const file = toMosaicFile({
      state: {
        ...initialFigureState(),
        pool: [{ ...poolItem("a.png"), filePath: item }],
      },
      canvas: CANVAS,
      appVersion: "0.1.0",
      folders: { open: [folder], expanded: [folder] },
    });
    await saveProject(
      { file, defaultName: "fig.mosaic", filePath: target },
      vi.fn(),
    );
  }

  const writePng = (filePath: string) =>
    sharp({
      create: { width: 3, height: 2, channels: 3, background: "#369" },
    }).toFile(filePath);

  it.each([
    ["", "fig1", "fig1"],
    [", its image spelled unlike the folder", "\u00e9", "e\u0301"],
  ])(
    "opens the copied folder when a project was duplicated together with its images%s (D12)",
    async (_how, name, inItem) => {
      const fig = path.join(dir, name);
      const copy = path.join(dir, `${name} copy`);
      await mkdir(fig);
      await writePng(path.join(fig, "a.png"));
      await saveWithImage(
        fig,
        path.join(dir, inItem, "a.png"),
        path.join(fig, "fig.mosaic"),
      );
      await cp(fig, copy, { recursive: true });

      const { folders } = await open(path.join(copy, "fig.mosaic"));
      expect(folders).toEqual({ open: [copy], expanded: [copy] });
    },
  );

  it("keeps the image folder of a project that moved up beside it (D12)", async () => {
    const lab = path.join(dir, "lab");
    const images = path.join(lab, "images");
    await mkdir(images, { recursive: true });
    await writePng(path.join(images, "a.png"));
    const project = path.join(images, "fig.mosaic");
    await saveWithImage(images, path.join(images, "a.png"), project);
    await copyFile(project, path.join(lab, "fig.mosaic"));

    const { folders } = await open(path.join(lab, "fig.mosaic"));
    expect(folders.open).toEqual([images]);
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

      const opened = await open(target);
      expect(opened.state).toEqual(saved);
      expect(opened.folders).toEqual({ open: [], expanded: [] });
    },
  );
});

describe("saveProject", () => {
  function fileWithImage(imgAbs: string) {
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
      appVersion: "0.1.0",
    });
  }

  it("writes straight to a known filePath without asking for one (D14)", async () => {
    const target = path.join(dir, "fig.mosaic");
    const pick = vi.fn();
    const r = await saveProject(
      {
        file: fileWithImage(path.join(dir, "img.png")),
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
        file: fileWithImage("/x/img.png"),
        defaultName: "Untitled.mosaic",
      },
      pick,
    );
    expect(pick).toHaveBeenCalledWith("Untitled.mosaic");
    expect(r).toEqual({ ok: false, reason: "canceled" });
  });

  it("stores relPath against the path that was picked", async () => {
    const sub = path.join(dir, "sub");
    await mkdir(sub);
    const picked = path.join(sub, "copy.mosaic");
    const r = await saveProject(
      {
        file: fileWithImage(path.join(dir, "img.png")),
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
        file: fileWithImage("/x/img.png"),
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
