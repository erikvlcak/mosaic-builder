import { describe, it, expect } from "vitest";
import {
  NO_FOLDERS,
  closeFolder,
  expandTo,
  openFolder,
  replaceFolder,
  toggleFolder,
  type FolderSet,
} from "../../src/renderer/model/folders";

const opened = (...folders: string[]): FolderSet =>
  folders.reduce(openFolder, NO_FOLDERS);

describe("openFolder", () => {
  it("lists each new folder after the others, expanded", () => {
    expect(opened("/b", "/a")).toEqual({
      open: ["/b", "/a"],
      expanded: ["/b", "/a"],
    });
  });

  it("only expands a folder that is already open", () => {
    const collapsed = toggleFolder(opened("/figs"), "/figs");
    expect(openFolder(collapsed, "/figs/")).toEqual({
      open: ["/figs"],
      expanded: ["/figs"],
    });
    const set = opened("/figs/Zl\u00e1");
    expect(openFolder(set, "/figs/Zla\u0301")).toBe(set);
  });

  it("shows a folder inside an open one there, with the way to it", () => {
    const collapsed = toggleFolder(opened("/figs"), "/figs");
    const set = openFolder(collapsed, "/figs/2026/may/raw");
    expect(set.open).toEqual(["/figs"]);
    expect(set.expanded).toEqual([
      "/figs",
      "/figs/2026",
      "/figs/2026/may",
      "/figs/2026/may/raw",
    ]);
  });

  it("puts a parent in the place of the folders it holds", () => {
    const set = openFolder(opened("/x", "/figs/a", "/y", "/figs/b"), "/figs");
    expect(set.open).toEqual(["/x", "/figs", "/y"]);
    expect(new Set(set.expanded)).toEqual(
      new Set(["/x", "/figs/a", "/y", "/figs/b", "/figs"]),
    );
  });
});

describe("a hidden folder inside an open one", () => {
  it("is a folder of its own, because the other one doesn't list it", () => {
    const both = {
      open: ["/data", "/data/.raw"],
      expanded: ["/data", "/data/.raw"],
    };
    expect(opened("/data", "/data/.raw")).toEqual(both);
    expect(new Set(opened("/data/.raw", "/data").open)).toEqual(
      new Set(both.open),
    );
    const inner = openFolder(both, "/data/.raw/may");
    expect(inner.open).toEqual(both.open);
    expect(inner.expanded).toEqual([...both.expanded, "/data/.raw/may"]);
  });

  it("stays when the other one is closed, and the other way round", () => {
    const set = openFolder(opened("/data", "/data/.raw"), "/data/.raw/may");
    expect(closeFolder(set, "/data")).toEqual({
      open: ["/data/.raw"],
      expanded: ["/data/.raw", "/data/.raw/may"],
    });
    expect(closeFolder(set, "/data/.raw")).toEqual(opened("/data"));
  });
});

describe("closeFolder", () => {
  it("forgets what is expanded in it, and nothing else", () => {
    const set = openFolder(opened("/figs", "/figs 2"), "/figs/a/b");
    expect(closeFolder(set, "/figs")).toEqual(opened("/figs 2"));
    expect(closeFolder(set, "/figs/a")).toBe(set);
  });
});

describe("replaceFolder", () => {
  it("puts the folder where the other one was", () => {
    const set = opened("/a", "/gone/", "/c");
    expect(replaceFolder(set, "/gone", "/found").open).toEqual([
      "/a",
      "/found",
      "/c",
    ]);
  });

  it("lists no folder twice when the new one lies in an open one or holds it", () => {
    const set = opened("/a", "/gone", "/c/d");
    expect(replaceFolder(set, "/gone", "/a/b")).toEqual({
      open: ["/a", "/c/d"],
      expanded: ["/a", "/c/d", "/a/b"],
    });
    expect(replaceFolder(set, "/gone", "/c").open).toEqual(["/a", "/c"]);
  });
});

describe("toggleFolder", () => {
  it("collapses a folder and expands it again with what was open below", () => {
    const set = openFolder(opened("/figs"), "/figs/a/b");
    const collapsed = toggleFolder(set, "/figs/a");
    expect(collapsed.expanded).toEqual(["/figs", "/figs/a/b"]);
    expect(new Set(toggleFolder(collapsed, "/figs/a").expanded)).toEqual(
      new Set(set.expanded),
    );
  });
});

describe("expandTo", () => {
  it("expands the folders down to the one that holds the file", () => {
    const set = toggleFolder(opened("C:\\Figs"), "C:\\Figs");
    expect(expandTo(set, "C:\\Figs\\May\\raw\\a.tif").expanded).toEqual([
      "C:\\Figs",
      "C:\\Figs\\May",
      "C:\\Figs\\May\\raw",
    ]);
  });

  it("changes nothing for a file elsewhere, or when all is expanded", () => {
    const set = opened("/figs");
    expect(expandTo(set, "/other/a.tif")).toBe(set);
    expect(expandTo(set, "/figs/a.tif")).toBe(set);
  });
});
