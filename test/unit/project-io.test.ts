import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  chmod,
  copyFile,
  cp,
  lstat,
  mkdir,
  mkdtemp,
  realpath,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import type { ImageHeader } from "../../src/preload/api";
import { onDisk, type Disk } from "../../src/main/disk/disk";
import { DriveSilentError } from "../../src/main/disk/silent";
import { fileStamp } from "../../src/main/file-stamp";
import { probeImage } from "../../src/main/images/read-image";
import {
  saveProjectToPath,
  loadProjectFromPath,
  saveProject,
  type SaveProjectDeps,
} from "../../src/main/project-io";
import { createServers } from "../../src/main/servers";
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
const HEADER: ImageHeader = {
  width: 3,
  height: 2,
  bitDepth: 8,
  pages: 1,
  stamp: { bytes: 1, mtimeMs: 1 },
};

// Windows has no permission bits.
const itWithPermissions = it.skipIf(process.platform === "win32");

/** For a save that asks nothing. */
const UNASKED: SaveProjectDeps = { pick: vi.fn(), askChanged: vi.fn() };

let dir: string;

beforeEach(async () => {
  dir = await realpath(await mkdtemp(path.join(tmpdir(), "mosaic-io-")));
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
    expect(parsed.schemaVersion).toBe(6);

    await expect(
      saveProjectToPath(path.join(dir, "fig.json"), file),
    ).rejects.toThrow(/extension/);
  });

  itWithPermissions(
    "leaves the previous good file intact when the write fails (atomic replace)",
    async () => {
      const target = path.join(dir, "fig.mosaic");
      // A previous good save the user must not lose.
      const original = '{"schemaVersion":6,"good":true}';
      await writeFile(target, original, "utf8");

      // A folder that nothing can be written to fails before any rename.
      await chmod(dir, 0o500);

      const file = toMosaicFile({
        state: initialFigureState(),
        canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
        appVersion: "0.1.0",
        now: () => "2026-05-02T10:00:00Z",
      });
      await expect(saveProjectToPath(target, file)).rejects.toThrow();
      await chmod(dir, 0o700);

      // The original file is byte-for-byte untouched.
      expect(await readFile(target, "utf8")).toBe(original);
    },
  );

  it("does not leave a stray .tmp behind on a successful save", async () => {
    const target = path.join(dir, "fig.mosaic");
    const file = toMosaicFile({
      state: initialFigureState(),
      canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
      appVersion: "0.1.0",
      now: () => "2026-05-02T10:00:00Z",
    });
    await saveProjectToPath(target, file);
    expect(await readdir(dir)).toEqual(["fig.mosaic"]);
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
    await saveProject({ file, defaultName: "fig.mosaic", filePath }, UNASKED);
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
    expect(r.file.schemaVersion).toBe(6);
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

  describe("a file that can't be opened", () => {
    const valid = () => fileWith([], path.join(dir, "fig.mosaic"));
    const DAMAGED = "fig.mosaic is damaged or is not a Mosaic Builder project.";

    it.each<[string, () => string, string]>([
      ["an empty file", () => "", DAMAGED],
      ["another JSON file", () => '{"not":"valid"}', DAMAGED],
      [
        "a grid that is too large",
        () => {
          const file = valid();
          return JSON.stringify({
            ...file,
            state: { ...file.state, rows: 11 },
          });
        },
        DAMAGED,
      ],
      ...[1, 2, 3, 4, 5].map(
        (schemaVersion): [string, () => string, string] => [
          `format ${schemaVersion}`,
          () => JSON.stringify({ ...valid(), schemaVersion }),
          "fig.mosaic was saved by an older version of Mosaic Builder, and this version can't open it.",
        ],
      ),
      [
        "a later format",
        () => JSON.stringify({ ...valid(), schemaVersion: 99 }),
        "fig.mosaic was saved by a newer version of Mosaic Builder. Update the app to open it.",
      ],
    ])("%s is refused in a sentence", async (_what, content, error) => {
      const target = path.join(dir, "fig.mosaic");
      await writeFile(target, content());
      const r = await loadProjectFromPath(target, probeImage);
      expect(r).toEqual({ ok: false, error });
    });

    it("is named when it is gone", async () => {
      const r = await loadProjectFromPath(
        path.join(dir, "gone.mosaic"),
        probeImage,
      );
      expect(r).toEqual({
        ok: false,
        error: "gone.mosaic isn't there any more.",
      });
    });
  });

  it("opens a file that an editor saved with a byte order mark", async () => {
    const target = path.join(dir, "fig.mosaic");
    const file = fileWith([], target);
    await writeFile(target, `\uFEFF${JSON.stringify(file)}`);
    expect((await open(target)).state).toEqual(file.state);
  });

  describe("an image that lies beside a copied project and at its saved place", () => {
    /** `exp1` with a project, and `exp2` with a copy of the project alone. */
    async function copyOnlyProject(inItsFolder = "") {
      const [exp1, exp2] = ["exp1", "exp2"].map((name) => path.join(dir, name));
      const images = path.join(exp1!, inItsFolder);
      const others = path.join(exp2!, inItsFolder);
      await mkdir(images, { recursive: true });
      await mkdir(others, { recursive: true });
      const image = path.join(images, "a.png");
      await writePng(image);
      const project = path.join(exp1!, "fig.mosaic");
      await saveWithImage(images, image, project);
      const copy = path.join(exp2!, "fig.mosaic");
      await copyFile(project, copy);
      return {
        image,
        images,
        others,
        copy,
        beside: path.join(others, "a.png"),
      };
    }
    const notesOf = async (project: string) => (await open(project)).notes;

    it("is the one beside it, and a message says so when they differ", async () => {
      const { image, copy, beside } = await copyOnlyProject();
      await writePng(beside, "#c00");
      await utimes(beside, 1000, 1000);
      const { state, notes } = await open(copy);
      expect(state.pool[0]!.filePath).toBe(beside);
      expect(notes).toEqual([
        `a.png is now the file in ${path.dirname(beside)}. The one in ${path.dirname(image)} has another size or date.`,
      ]);
    });

    it("needs no message for a copy, or when the first one is gone", async () => {
      const { image, copy, beside } = await copyOnlyProject();
      await copyFile(image, beside);
      const { atime, mtime } = await stat(image);
      await utimes(beside, atime, mtime);
      expect(await notesOf(copy)).toEqual([]);
      await rm(image);
      await utimes(beside, 1000, 1000);
      expect(await notesOf(copy)).toEqual([]);
    });

    it("keeps its own open folder, when the one beside it has none of its images", async () => {
      const { images, others, copy, beside } = await copyOnlyProject("images");
      await writePng(path.join(others, "b.png"));
      expect((await open(copy)).folders.open).toEqual([images]);
      await writePng(beside);
      expect((await open(copy)).folders.open).toEqual([others]);
    });
  });

  it("doesn't ask a server that only the project file names (F-1.21)", async () => {
    const target = path.join(dir, "fig.mosaic");
    await mkdir(path.join(dir, "share"));
    await writePng(path.join(dir, "share", "a.png"));
    const item = path.join(dir, "share", "a.png");
    await saveWithImage(path.join(dir, "share"), item, target);
    const refused = (filePath: string) =>
      filePath.includes("share") ? "lab" : null;
    const asked = vi.fn(() => Promise.resolve(HEADER));
    const r = await loadProjectFromPath(target, asked, refused);
    if (!r.ok) throw new Error(r.error);
    expect(asked).not.toHaveBeenCalled();
    expect(r.images).toEqual([]);
    expect(r.missing).toEqual([
      {
        imageId: "a.png",
        filename: "a.png",
        attemptedPaths: [item],
        server: "lab",
      },
    ]);
    expect(r.folders).toEqual([
      { path: path.join(dir, "share"), expanded: ["."] },
    ]);
  });

  it.skipIf(process.platform !== "win32")(
    "takes a server in a relative path for one as well (F-1.21)",
    async () => {
      const target = path.join(dir, "fig.mosaic");
      const file = fileWith([poolItem("a.png")], target);
      const relPath = "//no-such-server/share";
      const pool = file.state.pool.map((item) => ({
        ...item,
        relPath: `${relPath}/a.png`,
      }));
      const folders = [{ path: "C:\\gone", relPath, expanded: [] }];
      const state = { ...file.state, pool };
      await writeFile(target, JSON.stringify({ ...file, state, folders }));
      const servers = createServers({ file: path.join(dir, "servers.json") });
      const r = await loadProjectFromPath(target, probeImage, servers.refused);
      if (!r.ok) throw new Error(r.error);
      expect(r.missing).toMatchObject([{ server: "no-such-server" }]);
      expect(r.folders).toEqual([{ path: "C:\\gone", expanded: [] }]);
    },
  );

  itWithPermissions(
    "takes an image in a folder without access for one that can't be read, not for a missing one",
    async () => {
      const locked = path.join(dir, "locked");
      await mkdir(locked);
      const image = path.join(locked, "a.png");
      await writePng(image);
      const target = path.join(dir, "fig.mosaic");
      await saveWithImage(locked, image, target);
      await chmod(locked, 0o000);
      try {
        const r = await loadProjectFromPath(target, probeImage);
        if (!r.ok) throw new Error(r.error);
        expect(r.missing).toEqual([]);
        expect(r.images).toEqual([
          { imageId: "a.png", filePath: image, mime: "image/png" },
        ]);
      } finally {
        await chmod(locked, 0o700);
      }
    },
  );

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
        UNASKED,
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

    const { state, notes } = await open(path.join(after, "fig.mosaic"));
    const moved = path.join(after, "cells.tif");
    expect(state.pool).toMatchObject([
      { ...item, filePath: moved, stamp: await fileStamp(moved) },
    ]);
    expect(notes).toEqual([
      expect.stringContaining("has another size or date"),
    ]);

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
        pool: [{ ...poolItem("a.png"), width: 3, height: 2, filePath: item }],
      },
      canvas: CANVAS,
      appVersion: "0.1.0",
      folders: { open: [folder], expanded: [folder] },
    });
    await saveProject(
      { file, defaultName: "fig.mosaic", filePath: target },
      UNASKED,
    );
  }

  const writePng = (filePath: string, background = "#369") =>
    sharp({
      create: { width: 3, height: 2, channels: 3, background },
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

  it("opens a file as the same figure, and ignores an image's hash (B-keep5)", async () => {
    await sharp({
      create: { width: 30, height: 20, channels: 3, background: "#369" },
    }).toFile(path.join(dir, "a.png"));
    const saved: FigureState = {
      ...initialFigureState(),
      pool: [{ ...poolItem("a.png"), width: 30, height: 20 }],
    };
    saved.letterOverrides = { [saved.panels[0]!.id]: { text: "x" } };
    const target = path.join(dir, "fig.mosaic");
    const file = fileWith(saved.pool, target);
    const pool = file.state.pool.map((p) => ({ ...p, sha256: "deadbeef" }));
    await writeFile(
      target,
      JSON.stringify({ ...file, state: { ...saved, pool } }),
    );

    const opened = await open(target);
    const stamp = await fileStamp(path.join(dir, "a.png"));
    const [image] = saved.pool;
    expect(opened.state).toEqual({ ...saved, pool: [{ ...image, stamp }] });
    expect(opened.folders).toEqual({ open: [], expanded: [] });
  });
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

  const askChanged = vi.fn<SaveProjectDeps["askChanged"]>();
  const picks = (filePath: string) => () =>
    Promise.resolve({ canceled: false, filePath });

  beforeEach(() => void askChanged.mockReset().mockResolvedValue("cancel"));

  it("writes straight to a known filePath without asking for one (D14)", async () => {
    const target = path.join(dir, "fig.mosaic");
    const pick = vi.fn();
    const r = await saveProject(
      {
        file: fileWithImage(path.join(dir, "img.png")),
        defaultName: "fig.mosaic",
        filePath: target,
      },
      { pick, askChanged },
    );
    expect(r).toMatchObject({ ok: true, filePath: target });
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
      { pick, askChanged },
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
      { pick: picks(picked), askChanged },
    );
    expect(r).toMatchObject({ ok: true, filePath: picked });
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
      UNASKED,
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toBe("write-failed");
  });

  describe("on a drive that stops answering", () => {
    const silent = () => Promise.reject(new DriveSilentError());
    const target = () => path.join(dir, "fig.mosaic");
    const save = (disk: Partial<Disk>, openElsewhere: string[] = []) =>
      saveProject(
        {
          file: fileWithImage(path.join(dir, "img.png")),
          defaultName: "fig.mosaic",
          filePath: target(),
          version: "v1",
          openElsewhere,
        },
        { ...UNASKED, disk: { ...onDisk, ...disk } },
      );

    it.each([
      "readText",
      "findDestination",
      "writeNew",
      "replaceFile",
    ] as const)(
      "says so when %s gets no answer, and waits for nothing else",
      async (call) => {
        const remove = () => new Promise<never>(() => {});
        expect(await save({ [call]: silent, remove })).toEqual({
          ok: false,
          reason: "write-failed",
          message:
            "the drive doesn't answer. Save As… can write the project elsewhere.",
        });
      },
    );

    it("still saves when only the file of another tab is there", async () => {
      const realPath = (file: string) =>
        file === "/dead/b.mosaic" ? silent() : onDisk.realPath(file);
      const result = await save({ realPath }, ["/dead/b.mosaic"]);
      expect(result).toMatchObject({ ok: true });
    });

    it("opens a project whose images are there, and lists them as missing", async () => {
      await save({});
      const stat = (file: string) =>
        file.endsWith(".png") ? silent() : onDisk.stat(file);
      const probe = vi.fn();
      const disk = { ...onDisk, stat };
      const r = await loadProjectFromPath(target(), probe, () => null, disk);
      expect(r).toMatchObject({ ok: true, images: [], missing: [{}] });
      expect(probe).not.toHaveBeenCalled();
    });
  });

  describe("on a file that changed since the tab read or wrote it", () => {
    const OTHERS = '{"by":"someone else"}';
    const target = () => path.join(dir, "fig.mosaic");
    const input = (version?: string) => ({
      file: fileWithImage(path.join(dir, "img.png")),
      defaultName: "fig.mosaic",
      filePath: target(),
      ...(version === undefined ? {} : { version }),
    });
    const save = (version?: string, pick: SaveProjectDeps["pick"] = vi.fn()) =>
      saveProject(input(version), { pick, askChanged });

    async function savedThenChanged(): Promise<string> {
      const first = await save();
      if (!first.ok) throw new Error(first.message);
      await writeFile(target(), OTHERS);
      return first.version;
    }

    it("asks, and Cancel leaves it alone", async () => {
      const version = await savedThenChanged();
      expect(await save(version)).toEqual({ ok: false, reason: "canceled" });
      expect(askChanged).toHaveBeenCalledWith("fig.mosaic");
      expect(await readFile(target(), "utf8")).toBe(OTHERS);
    });

    it("overwrites it on request", async () => {
      const version = await savedThenChanged();
      askChanged.mockResolvedValue("overwrite");
      expect((await save(version)).ok).toBe(true);
      expect(await readFile(target(), "utf8")).not.toBe(OTHERS);
    });

    it("saves elsewhere on request", async () => {
      const version = await savedThenChanged();
      askChanged.mockResolvedValue("save-as");
      const copy = path.join(dir, "copy.mosaic");
      expect(await save(version, picks(copy))).toMatchObject({
        ok: true,
        filePath: copy,
      });
      expect(await readFile(target(), "utf8")).toBe(OTHERS);
    });

    it("asks nothing when only its time changed, or it is gone", async () => {
      const first = await save();
      if (!first.ok) throw new Error(first.message);
      await writeFile(target(), await readFile(target()));
      const second = await save(first.version);
      if (!second.ok) throw new Error(second.message);
      await rm(target());
      expect((await save(second.version)).ok).toBe(true);
      expect(askChanged).not.toHaveBeenCalled();
    });

    it("knows the version of an opened file", async () => {
      await save();
      const opened = await loadProjectFromPath(target(), () =>
        Promise.resolve(HEADER),
      );
      if (!opened.ok) throw new Error(opened.error);
      expect((await save(opened.version)).ok).toBe(true);
      expect(askChanged).not.toHaveBeenCalled();
      await save();
      await writeFile(target(), OTHERS);
      await save(opened.version);
      expect(askChanged).toHaveBeenCalledOnce();
    });
  });

  it("refuses the file of another tab, in any spelling", async () => {
    const taken = path.join(dir, "a.mosaic");
    await writeFile(taken, "a");
    const openElsewhere = [path.join(dir, ".", "a.mosaic")];
    const r = await saveProject(
      { file: fileWithImage("/x/i.png"), defaultName: "b", openElsewhere },
      { pick: picks(taken), askChanged },
    );
    expect(r).toEqual({
      ok: false,
      reason: "write-failed",
      message:
        "a.mosaic is open in another tab. Close that tab first, or choose another name.",
    });
    expect(await readFile(taken, "utf8")).toBe("a");
  });

  it("lets two saves of one file run at the same time", async () => {
    const target = path.join(dir, "fig.mosaic");
    const save = () =>
      saveProject(
        {
          file: fileWithImage("/x/i.png"),
          defaultName: "",
          filePath: target,
        },
        UNASKED,
      );
    const results = await Promise.all([save(), save(), save()]);
    expect(results.map((r) => r.ok)).toEqual([true, true, true]);
    expect(await readdir(dir)).toEqual(["fig.mosaic"]);
  });

  describe("a save that fails", () => {
    const failing = async (filePath: string) => {
      const r = await saveProject(
        { file: fileWithImage("/x/i.png"), defaultName: "", filePath },
        UNASKED,
      );
      return r.ok ? null : r.message;
    };

    it("says that the folder is gone", async () => {
      expect(await failing(path.join(dir, "gone", "a.mosaic"))).toBe(
        "its folder is gone. Save As… can write the project elsewhere.",
      );
    });

    itWithPermissions("says that the folder can't be written to", async () => {
      const locked = path.join(dir, "locked");
      await mkdir(locked);
      await chmod(locked, 0o500);
      expect(await failing(path.join(locked, "a.mosaic"))).toBe(
        "its folder can't be written to. Save As… can write the project elsewhere.",
      );
    });

    it("leaves a write-protected file alone, and says so", async () => {
      const target = path.join(dir, "fig.mosaic");
      await writeFile(target, "protected");
      await chmod(target, 0o444);
      expect(await failing(target)).toBe(
        "fig.mosaic is write-protected. Save As… can write the project elsewhere.",
      );
      expect(await readFile(target, "utf8")).toBe("protected");
      await chmod(target, 0o666);
    });
  });

  itWithPermissions(
    "writes to the file behind a link, and keeps its permissions",
    async () => {
      await mkdir(path.join(dir, "real"));
      const real = path.join(dir, "real", "fig.mosaic");
      const link = path.join(dir, "link.mosaic");
      await writeFile(real, "old", { mode: 0o600 });
      await symlink(real, link);
      const r = await saveProject(
        { file: fileWithImage("/x/i.png"), defaultName: "", filePath: link },
        UNASKED,
      );
      expect(r).toMatchObject({ ok: true, filePath: link });
      expect((await lstat(link)).isSymbolicLink()).toBe(true);
      expect(await readFile(real, "utf8")).toContain("schemaVersion");
      expect((await stat(real)).mode & 0o777).toBe(0o600);
      expect(await readdir(path.join(dir, "real"))).toEqual(["fig.mosaic"]);
    },
  );
});
