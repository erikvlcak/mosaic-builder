import { describe, expect, it } from "vitest";
import type { FolderEntry, FolderListing } from "../../src/preload/api";
import {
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
