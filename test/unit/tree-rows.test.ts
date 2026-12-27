import { describe, expect, it } from "vitest";
import type { FolderEntry, FolderListing } from "../../src/preload/api";
import {
  canShow,
  foldersOnScreen,
  treeRows,
} from "../../src/renderer/components/FileTree/tree-rows";
import { pathKey } from "../../src/renderer/model/paths";

const sub = (path: string, name: string): FolderEntry => ({
  kind: "folder",
  name,
  path,
});
const stamp = { bytes: 1, mtimeMs: 1 };
const file = (path: string, name: string): FolderEntry => ({
  kind: "image",
  name,
  path,
  mime: "image/tiff",
  stamp,
});

const listings = (
  all: Record<string, FolderEntry[] | "missing" | "unreadable">,
): ReadonlyMap<string, FolderListing> =>
  new Map(
    Object.entries(all).map(([path, what]) => [
      pathKey(path),
      typeof what === "string"
        ? { ok: false, reason: what }
        : { ok: true, entries: what },
    ]),
  );

describe("treeRows", () => {
  it("lists each expanded folder's content below it, one step further in", () => {
    const rows = treeRows(
      { open: ["/figs", "/more"], expanded: ["/figs", "/figs/a", "/more/x"] },
      listings({
        "/figs": [
          sub("/figs/a", "a"),
          sub("/figs/b", "b"),
          file("/figs/1", "1"),
        ],
        "/figs/a": [file("/figs/a/2", "2")],
        // Collapsed since they were read.
        "/figs/b": [file("/figs/b/3", "3")],
        "/more": [sub("/more/x", "x")],
      }),
    );
    const isOpenFolder = true;
    expect(rows).toEqual([
      {
        kind: "folder",
        path: "/figs",
        name: "figs",
        depth: 0,
        isOpenFolder,
        expanded: true,
      },
      {
        kind: "folder",
        path: "/figs/a",
        name: "a",
        depth: 1,
        isOpenFolder: false,
        expanded: true,
      },
      {
        kind: "file",
        path: "/figs/a/2",
        name: "2",
        depth: 2,
        mime: "image/tiff",
        stamp,
      },
      {
        kind: "folder",
        path: "/figs/b",
        name: "b",
        depth: 1,
        isOpenFolder: false,
        expanded: false,
      },
      {
        kind: "file",
        path: "/figs/1",
        name: "1",
        depth: 1,
        mime: "image/tiff",
        stamp,
      },
      {
        kind: "folder",
        path: "/more",
        name: "more",
        depth: 0,
        isOpenFolder,
        expanded: false,
      },
    ]);
  });

  it("says why an expanded folder shows nothing, but not while it is read", () => {
    const open = ["/gone", "/locked", "/empty", "/reading"];
    const rows = treeRows(
      { open, expanded: open },
      listings({ "/gone": "missing", "/locked": "unreadable", "/empty": [] }),
    );
    expect(rows.filter((row) => row.kind === "note")).toEqual([
      { kind: "note", folder: "/gone", depth: 1, note: "missing" },
      { kind: "note", folder: "/locked", depth: 1, note: "unreadable" },
      { kind: "note", folder: "/empty", depth: 1, note: "empty" },
    ]);
  });

  it("says that a collapsed open folder is missing", () => {
    const rows = treeRows(
      {
        open: ["/gone", "/locked", "/empty", "/pics"],
        expanded: ["/pics"],
      },
      listings({
        "/gone": "missing",
        "/locked": "unreadable",
        "/empty": [],
        "/pics": [sub("/pics/s", "s")],
        "/pics/s": "missing",
      }),
    );
    expect(rows.map((row) => (row.kind === "note" ? row : row.path))).toEqual([
      "/gone",
      { kind: "note", folder: "/gone", depth: 1, note: "missing" },
      "/locked",
      "/empty",
      "/pics",
      "/pics/s",
    ]);
  });

  it("names an open folder by its last part, and a drive by its path", () => {
    const open = ["/figs/May/", "D:\\data\\run 1", "/", "C:\\"];
    const rows = treeRows({ open, expanded: [] }, new Map());
    expect(rows.map((row) => row.kind === "folder" && row.name)).toEqual([
      "May",
      "run 1",
      "/",
      "C:\\",
    ]);
  });

  it("knows a folder by both spellings of an accent", () => {
    const rows = treeRows(
      { open: ["/Zla\u0301"], expanded: ["/Zl\u00e1"] },
      listings({ "/Zl\u00e1": [file("/Zl\u00e1/1", "1")] }),
    );
    expect(rows).toHaveLength(2);
  });
});

describe("foldersOnScreen", () => {
  it("leaves out a folder below a collapsed one", () => {
    const all = ["/figs", "/figs/a", "/figs/a/b"];
    const open = ["/figs"];
    expect(foldersOnScreen({ open, expanded: all })).toEqual(all);
    expect(foldersOnScreen({ open, expanded: ["/figs", "/figs/a/b"] })).toEqual(
      ["/figs"],
    );
    expect(foldersOnScreen({ open, expanded: ["/figs/a"] })).toEqual([]);
  });
});

describe("canShow", () => {
  const top = [sub("/p/s", "s"), file("/p/a.png", "a.png")];
  const inSub = [file("/p/s/a.png", "a.png")];

  it.each([
    ["nothing is read yet", {}, "/p/s/a.png", true],
    ["only the top is read", { "/p": top }, "/p/s/a.png", true],
    ["all is read", { "/p": top, "/p/s": inSub }, "/p/s/a.png", true],
    ["its folder has it no more", { "/p": top }, "/p/b.png", false],
    ["a deeper folder has it no more", { "/p/s": [] }, "/p/s/a.png", false],
    ["the next folder is gone", { "/p": [] }, "/p/s/a.png", false],
    [
      "the open folder is gone",
      { "/p": "missing" as const },
      "/p/a.png",
      false,
    ],
    [
      "a folder can't be read",
      { "/p": top, "/p/s": "unreadable" as const },
      "/p/s/a.png",
      false,
    ],
    ["a folder has its name now", { "/p": top }, "/p/s", false],
    ["it is hidden", {}, "/p/.h/a.png", false],
    ["it lies elsewhere", {}, "/q/a.png", false],
  ])("when %s", (_when, read, path, expected) => {
    expect(canShow(["/o", "/p"], listings(read), path)).toBe(expected);
  });

  it("has no file that is known to be missing, until its folder lists it", () => {
    const shows = (read: Parameters<typeof listings>[0]) =>
      canShow(["/p"], listings(read), "/p/s/a.png", true);
    expect(shows({})).toBe(false);
    expect(shows({ "/p": top })).toBe(false);
    expect(shows({ "/p": top, "/p/s": inSub })).toBe(true);
  });

  it("finds the file of a hidden folder that is open too", () => {
    const read = listings({
      "/p": top,
      "/p/.h": [file("/p/.h/a.png", "a.png")],
    });
    expect(canShow(["/p", "/p/.h"], read, "/p/.h/a.png")).toBe(true);
  });

  it("knows a file by both spellings of an accent", () => {
    const read = listings({
      "/p": [sub("/p/Zla\u0301", "Zla\u0301")],
      "/p/Zla\u0301": [file("/p/Zla\u0301/a\u0301.png", "a\u0301.png")],
    });
    expect(canShow(["/p"], read, "/p/Zl\u00e1/\u00e1.png")).toBe(true);
  });
});
