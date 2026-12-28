import { describe, it, expect } from "vitest";
import {
  toMosaicFile,
  withRelPathsFor,
  foldersFrom,
  fromMosaicFile,
} from "../../src/renderer/model/serialize";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import {
  figureReducer,
  relinkPoolImage,
} from "../../src/renderer/model/figure-actions";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import type { FolderSet } from "../../src/renderer/model/folders";
import { validateMosaicFile } from "../../src/renderer/model/schema";

const SAMPLE_IMG: ImagePoolItem = {
  id: "img1",
  filename: "sample.png",
  filePath: "/Users/erik/proj/images/sample.png",
  mime: "image/png",
  width: 100,
  height: 100,
  bitDepth: 8,
};

it("a project has nothing that is only true of the file as it is now", () => {
  const typed = { unit: "um", pixelsPerUnit: 2, source: "manual" } as const;
  const item: ImagePoolItem = {
    ...SAMPLE_IMG,
    stamp: { bytes: 1, mtimeMs: 1 },
    realPath: "/elsewhere/sample.png",
    printScale: { unit: "um", pixelsPerUnit: 0.01, source: "tiff-meta" },
    calibration: { ...typed, needsCheck: true },
  };
  const { state } = toMosaicFile({
    state: { ...initialFigureState(), pool: [item] },
    canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
    appVersion: "0.1.0",
  });
  expect(state.pool).toStrictEqual([
    { ...SAMPLE_IMG, calibration: { ...typed, needsCheck: true } },
  ]);
});

describe("toMosaicFile", () => {
  it("emits schemaVersion=6, app=mosaic-builder, copies state through", () => {
    const f = toMosaicFile({
      state: initialFigureState(),
      canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
      appVersion: "0.1.0",
      now: () => "2026-05-02T10:00:00Z",
    });
    expect(f.schemaVersion).toBe(6);
    expect(f.app).toBe("mosaic-builder");
    expect(f.appVersion).toBe("0.1.0");
    expect(f.createdAt).toBe("2026-05-02T10:00:00Z");
    expect(f.canvas.widthPx).toBe(800);
    expect(f.state.rows).toBe(2);
  });

  it("keeps the time a figure was first saved", () => {
    const f = toMosaicFile({
      state: initialFigureState(),
      canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
      appVersion: "0.1.0",
      createdAt: "2026-05-02T10:00:00Z",
      now: () => "2026-12-27T10:00:00Z",
    });
    expect(f.createdAt).toBe("2026-05-02T10:00:00Z");
    expect(f.modifiedAt).toBe("2026-12-27T10:00:00Z");
  });

  it("computes posix relPath relative to .mosaic dir", () => {
    const state = { ...initialFigureState(), pool: [SAMPLE_IMG] };
    const f = withRelPathsFor(
      toMosaicFile({
        state,
        canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
        appVersion: "0.1.0",
        now: () => "2026-05-02T10:00:00Z",
      }),
      "/Users/erik/proj/figure.mosaic",
    );
    expect(f.state.pool[0]!.relPath).toBe("./images/sample.png");
    expect(f.state.pool[0]!.filePath).toBe(
      "/Users/erik/proj/images/sample.png",
    );
  });

  it("falls back to no relPath if filePath is on a different volume / windows drive", () => {
    const winImg: ImagePoolItem = {
      ...SAMPLE_IMG,
      filePath: "D:\\\\elsewhere\\\\sample.png",
    };
    const state = { ...initialFigureState(), pool: [winImg] };
    const f = withRelPathsFor(
      toMosaicFile({
        state,
        canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
        appVersion: "0.1.0",
        now: () => "2026-05-02T10:00:00Z",
      }),
      "/Users/erik/proj/figure.mosaic",
    );
    // Different volume: relPath must be undefined; absolute fallback only.
    expect(f.state.pool[0]!.relPath).toBeUndefined();
  });

  // 2.1: relPath was silently never produced on Windows because the old
  // isPosixAbsolute check only matched "/"-rooted paths. These use a genuinely
  // Windows-native mosaicPath (drive letter + backslashes), which the previous
  // "different volume" test never did.
  it("computes forward-slash relPath for a same-drive Windows path", () => {
    const winImg: ImagePoolItem = {
      ...SAMPLE_IMG,
      filePath: "C:\\Users\\erik\\proj\\images\\sample.png",
    };
    const state = { ...initialFigureState(), pool: [winImg] };
    const f = withRelPathsFor(
      toMosaicFile({
        state,
        canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
        appVersion: "0.1.0",
        now: () => "2026-05-02T10:00:00Z",
      }),
      "C:\\Users\\erik\\proj\\figure.mosaic",
    );
    // Stored relPath is always forward-slash so it round-trips on both OSes.
    expect(f.state.pool[0]!.relPath).toBe("./images/sample.png");
  });

  it("compares Windows drive letters case-insensitively", () => {
    const winImg: ImagePoolItem = {
      ...SAMPLE_IMG,
      filePath: "c:\\Users\\erik\\proj\\images\\sample.png",
    };
    const state = { ...initialFigureState(), pool: [winImg] };
    const f = withRelPathsFor(
      toMosaicFile({
        state,
        canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
        appVersion: "0.1.0",
        now: () => "2026-05-02T10:00:00Z",
      }),
      "C:\\Users\\erik\\proj\\figure.mosaic",
    );
    expect(f.state.pool[0]!.relPath).toBe("./images/sample.png");
  });

  it("omits relPath when the image is on a different Windows drive", () => {
    const winImg: ImagePoolItem = {
      ...SAMPLE_IMG,
      filePath: "D:\\media\\sample.png",
    };
    const state = { ...initialFigureState(), pool: [winImg] };
    const f = withRelPathsFor(
      toMosaicFile({
        state,
        canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
        appVersion: "0.1.0",
        now: () => "2026-05-02T10:00:00Z",
      }),
      "C:\\Users\\erik\\proj\\figure.mosaic",
    );
    expect(f.state.pool[0]!.relPath).toBeUndefined();
  });

  it("computes relPath for UNC paths on the same share", () => {
    const uncImg: ImagePoolItem = {
      ...SAMPLE_IMG,
      filePath: "\\\\nas\\lab\\proj\\images\\sample.png",
    };
    const state = { ...initialFigureState(), pool: [uncImg] };
    const f = withRelPathsFor(
      toMosaicFile({
        state,
        canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
        appVersion: "0.1.0",
        now: () => "2026-05-02T10:00:00Z",
      }),
      "\\\\nas\\lab\\proj\\figure.mosaic",
    );
    expect(f.state.pool[0]!.relPath).toBe("./images/sample.png");
  });

  it("omits relPath across different UNC shares", () => {
    const uncImg: ImagePoolItem = {
      ...SAMPLE_IMG,
      filePath: "\\\\nas\\other\\sample.png",
    };
    const state = { ...initialFigureState(), pool: [uncImg] };
    const f = withRelPathsFor(
      toMosaicFile({
        state,
        canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
        appVersion: "0.1.0",
        now: () => "2026-05-02T10:00:00Z",
      }),
      "\\\\nas\\lab\\proj\\figure.mosaic",
    );
    expect(f.state.pool[0]!.relPath).toBeUndefined();
  });
});

describe("open folders", () => {
  const save = (folders: FolderSet) =>
    toMosaicFile({
      state: initialFigureState(),
      canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
      appVersion: "0.1.0",
      folders,
    });

  /** One open folder, saved with the project at `mosaicPath`. */
  const relPathOf = (folder: string, mosaicPath: string) => {
    const file = save({ open: [folder], expanded: [] });
    const old = file.folders!.map((f) => ({ ...f, relPath: "./old" }));
    const saved = withRelPathsFor({ ...file, folders: old }, mosaicPath);
    return saved.folders![0]!.relPath;
  };

  it("come back in their order, with what was expanded in each (B9)", () => {
    const set: FolderSet = {
      // The second is collapsed, and remembers a subfolder.
      open: ["/figs/Day 1", "/figs/2026", "/scans"],
      expanded: ["/figs/Day 1", "/figs/2026/may/raw", "/scans"],
    };
    const { folders } = save(set);
    expect(folders).toEqual([
      { path: "/figs/Day 1", expanded: ["."] },
      { path: "/figs/2026", expanded: ["may/raw"] },
      { path: "/scans", expanded: ["."] },
    ]);
    expect(foldersFrom(folders!)).toEqual(set);
  });

  it("come back with Windows paths, also a whole drive", () => {
    const set: FolderSet = {
      open: ["C:\\Figs", "D:\\"],
      expanded: ["C:\\Figs\\may\\raw", "D:\\", "D:\\scans"],
    };
    const { folders } = save(set);
    expect(folders).toEqual([
      { path: "C:\\Figs", expanded: ["may/raw"] },
      { path: "D:\\", expanded: [".", "scans"] },
    ]);
    expect(foldersFrom(folders!)).toEqual(set);
  });

  it("keep a subfolder that spells the folder's accent another way", () => {
    const { folders } = save({
      open: ["/figs/Zl\u00e1"],
      expanded: ["/figs/Zla\u0301", "/figs/Zla\u0301/raw"],
    });
    expect(folders![0]!.expanded).toEqual([".", "raw"]);
  });

  it("keep a backslash that is part of a name", () => {
    const set: FolderSet = {
      open: ["/figs"],
      expanded: ["/figs/day\\1", "/figs/day\\1/raw"],
    };
    const { folders } = save(set);
    expect(folders![0]!.expanded).toEqual(["day\\1", "day\\1/raw"]);
    expect(foldersFrom(folders!)).toEqual(set);
  });

  it("leave no field in a project without any", () => {
    expect(save({ open: [], expanded: [] })).not.toHaveProperty("folders");
  });

  it.each([
    ["beside the project", "/figs/images", "/figs/a.mosaic", "./images"],
    ["the project's own", "/figs", "/figs/a.mosaic", "."],
    ["a parent of it", "/figs", "/figs/may/raw/a.mosaic", "../.."],
    ["spelled another way", "/Zl\u00e1", "/Zla\u0301/a.mosaic", "."],
    ["a Windows drive", "D:\\", "d:\\figs\\a.mosaic", ".."],
    ["in another case", "C:\\Figs\\raw", "c:\\figs\\a.mosaic", "./raw"],
    [
      "in another case on a share",
      "\\\\lab\\data\\Figs\\raw",
      "\\\\LAB\\data\\figs\\a.mosaic",
      "./raw",
    ],
    ["on another drive", "D:\\raw", "C:\\figs\\a.mosaic", undefined],
  ])(
    "get their place for the path written: %s",
    (_what, folder, mosaicPath, relPath) => {
      expect(relPathOf(folder, mosaicPath)).toBe(relPath);
    },
  );

  it("stay apart when two of them are now in one place", () => {
    const set = foldersFrom([
      { path: "/figs/may", expanded: ["raw"] },
      { path: "/scans", expanded: [] },
      { path: "/figs", expanded: [] },
      { path: "/scans/", expanded: ["."] },
    ]);
    expect(set.open).toEqual(["/figs", "/scans"]);
    // "/figs" was collapsed and stays so.
    expect(set.expanded).toEqual(["/figs/may/raw", "/scans/"]);
  });

  it("expand nothing outside the folder", () => {
    const { expanded } = foldersFrom([
      { path: "/figs", expanded: ["..", "may/../../etc", "..may"] },
      { path: "C:\\figs", expanded: ["may\\..\\..\\etc"] },
    ]);
    expect(expanded).toEqual(["/figs/..may"]);
  });
});

describe("fromMosaicFile", () => {
  it("returns the contained FigureState and canvas, stripping relPath/sha256 from runtime pool", () => {
    const saved = toMosaicFile({
      state: { ...initialFigureState(), pool: [SAMPLE_IMG] },
      canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
      appVersion: "0.1.0",
      now: () => "2026-05-02T10:00:00Z",
    });
    const pool = [
      { ...SAMPLE_IMG, relPath: "./images/sample.png", sha256: "deadbeef" },
    ];
    const r = fromMosaicFile({ ...saved, state: { ...saved.state, pool } });
    expect(r.state.pool[0]!.id).toBe("img1");
    // runtime pool item has no relPath/sha256 — those are for main and old files.
    expect(
      (r.state.pool[0] as unknown as Record<string, unknown>).relPath,
    ).toBeUndefined();
    expect(
      (r.state.pool[0] as unknown as Record<string, unknown>).sha256,
    ).toBeUndefined();
    expect(r.canvas.widthPx).toBe(800);
  });
});

describe("relink round-trip (2.2)", () => {
  it("a relinked image's new path is what serialize writes on the next save", () => {
    // Simulate loading a project whose image sits at a now-broken path.
    const broken: ImagePoolItem = {
      ...SAMPLE_IMG,
      filePath: "/old/gone/sample.png",
    };
    let state = { ...initialFigureState(), pool: [broken] };

    // User relinks it to a new location (RelinkModal → relinkPoolImage).
    state = figureReducer(
      state,
      relinkPoolImage("img1", {
        filePath: "/Users/erik/proj/images/sample.png",
        mime: "image/png",
        width: 100,
        height: 100,
        bitDepth: 8,
        stamp: { bytes: 2, mtimeMs: 2 },
      }),
    );

    // The next save must record the relinked location — path AND a fresh
    // relPath relative to the .mosaic dir — not the stale broken path.
    const f = withRelPathsFor(
      toMosaicFile({
        state,
        canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
        appVersion: "0.1.0",
        now: () => "2026-05-02T10:00:00Z",
      }),
      "/Users/erik/proj/figure.mosaic",
    );
    expect(f.state.pool[0]!.filePath).toBe(
      "/Users/erik/proj/images/sample.png",
    );
    expect(f.state.pool[0]!.relPath).toBe("./images/sample.png");
  });
});

describe("the styles of a project", () => {
  const reopened = (state: FigureState): FigureState => {
    const canvas = { widthPx: 800, heightPx: 600, background: "#FFFFFF" };
    const file = toMosaicFile({ state, canvas, appVersion: "0.1.0" });
    const read = validateMosaicFile(JSON.parse(JSON.stringify(file)));
    if (!read.ok) throw new Error(read.error);
    return fromMosaicFile(read.value).state;
  };
  const place = { z: 0, x: 10, y: 10 };
  const bar = { z: 0, kind: "scalebar", lengthUnit: "um" } as const;

  it("come back, the figure's and what an element sets itself", () => {
    const blank = initialFigureState();
    const panelId = blank.panels[0]!.id;
    const { letters, text, symbols, scalebar } = blank.globalStyle;
    const state: FigureState = {
      ...blank,
      globalStyle: {
        letters: { ...letters, bgColor: "#112233", corner: "br" },
        text: { ...text, sizePt: 20, halo: false },
        symbols: { ...symbols, strokeStyle: "dotted", newSizePx: 90 },
        scalebar: { ...scalebar, corner: "tl", showLabel: false },
      },
      letterOverrides: {
        // No background, and no halo, where the figure's letters have them.
        [panelId]: {
          text: "Z",
          style: { bgColor: "#FFFFFF00", halo: false, corner: "tr" },
        },
      },
      annotations: [
        {
          ...place,
          id: "t1",
          kind: "text",
          text: "Legend",
          style: { bgColor: "#FFFFFF00", halo: true },
        },
        { ...place, id: "t2", kind: "text", text: "follows" },
        {
          ...place,
          id: "s1",
          kind: "symbol",
          symbolId: "shape-circle",
          sizePx: 20,
          rotationDeg: 0,
          style: { halo: false, strokeWidthPx: 0 },
        },
        {
          ...bar,
          id: "b1",
          panelId,
          lengthValue: 50,
          style: { corner: "br", halo: false },
        },
      ],
    };
    expect(reopened(state)).toEqual(state);
  });

  it("lose what a kind has no setting for, and are gone when nothing is left", () => {
    const blank = initialFigureState();
    const panelId = blank.panels[0]!.id;
    const unknown = { style: { shadow: true } } as object;
    const back = reopened({
      ...blank,
      letterOverrides: { [panelId]: unknown },
      annotations: [
        { ...place, id: "t1", kind: "text", text: "a", ...unknown },
        { ...bar, id: "b1", panelId, lengthValue: 50, style: {} },
      ],
    });
    expect(back.letterOverrides).toEqual({});
    for (const a of back.annotations) expect(a).not.toHaveProperty("style");
  });
});

describe("the layout of a project", () => {
  it("toMosaicFile writes schemaVersion 6 with state.layout", () => {
    const state = initialFigureState();
    const file = toMosaicFile({
      state,
      canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
      appVersion: "0.1.0",
      now: () => "2026-05-09T00:00:00.000Z",
    });
    expect(file.schemaVersion).toBe(6);
    expect(file.state.layout).toEqual({
      kind: "uniform",
      colWeights: [0.5, 0.5],
      rowWeights: [0.5, 0.5],
    });
  });

  it("round-trips a free-form layout", () => {
    const state = initialFigureState();
    const free: typeof state = {
      ...state,
      layout: {
        kind: "free",
        rects: {
          "panel-1": { x: 0, y: 0, w: 100, h: 100 },
          "panel-2": { x: 100, y: 0, w: 100, h: 100 },
          "panel-3": { x: 0, y: 100, w: 100, h: 100 },
          "panel-4": { x: 100, y: 100, w: 100, h: 100 },
        },
      },
    };
    const file = toMosaicFile({
      state: free,
      canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
      appVersion: "0.1.0",
    });
    const back = fromMosaicFile(file);
    expect(back.state.layout).toEqual(free.layout);
  });
});
