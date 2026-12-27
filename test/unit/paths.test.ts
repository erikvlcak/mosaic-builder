import { afterEach, describe, it, expect, vi } from "vitest";
import {
  fileKey,
  foldersTo,
  isHiddenName,
  isInside,
  isSameOrInside,
  isTreeFile,
  pathKey,
} from "../../src/renderer/model/paths";

describe("the capitals of a path without a drive", () => {
  async function pathsOn(platform: string) {
    vi.stubGlobal("navigator", { platform });
    vi.resetModules();
    return import("../../src/renderer/model/paths");
  }
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("don't count on a Mac, whose disk takes both for one file", async () => {
    const { samePath, isInside } = await pathsOn("MacIntel");
    expect(samePath("/Figs/Scan.TIF", "/figs/scan.tif")).toBe(true);
    expect(isInside("/Figs", "/figs/scan.tif")).toBe(true);
  });

  it("count on Linux", async () => {
    const { samePath } = await pathsOn("Linux x86_64");
    expect(samePath("/Figs/Scan.TIF", "/figs/scan.tif")).toBe(false);
  });
});

describe("fileKey", () => {
  it("is that of the file which a link leads to", () => {
    expect(fileKey("/lk/link.png", "/lk/x.png")).toBe(fileKey("/lk/x.png"));
    expect(fileKey("/lk/y.png")).not.toBe(fileKey("/lk/x.png"));
  });
});

describe("pathKey", () => {
  it.each([
    ["an accent on its own", "/figs/Zla\u0301", "/figs/Zl\u00e1"],
    ["a slash at the end", "/figs/day 1/", "/figs/day 1"],
    ["the case of a Windows path", "C:\\Figs\\A.TIF", "c:\\figs\\a.tif"],
    ["the separators of a Windows path", "C:/figs/a.tif", "C:\\figs\\a.tif"],
    ["the case on a Windows share", "\\\\NAS\\Figs", "\\\\nas\\figs\\"],
  ])("is the same whatever %s", (_what, a, b) => {
    expect(pathKey(a)).toBe(pathKey(b));
  });

  it.each([["a backslash, which a name may have", "/figs/a\\b", "/figs/a/b"]])(
    "tells posix paths apart by %s",
    (_what, a, b) => {
      expect(pathKey(a)).not.toBe(pathKey(b));
    },
  );
});

describe("isInside", () => {
  it.each([
    ["/figs", "/figs/a.tif", true],
    ["/figs", "/figs/day 1/raw/a.tif", true],
    ["/figs/", "/figs/a.tif", true],
    ["/figs", "/figs", false],
    ["/figs", "/figs/", false],
    ["/figs/day", "/figs/day 1/a.tif", false],
    ["/figs/day 1", "/figs", false],
    ["/", "/a.tif", true],
    ["/", "/", false],
    ["C:\\", "C:\\a.tif", true],
    ["C:\\", "D:\\a.tif", false],
    ["C:\\figs", "c:\\Figs\\a.tif", true],
    ["\\\\nas\\figs", "\\\\nas\\figs\\a.tif", true],
    ["/figs/Zla\u0301", "/figs/Zl\u00e1/a.tif", true],
  ])("%s holds %s: %s", (folder, path, expected) => {
    expect(isInside(folder, path)).toBe(expected);
  });
});

describe("isSameOrInside", () => {
  it("is true for the folder itself, and for what lies in it", () => {
    expect(isSameOrInside("C:\\Figs", "c:/figs/")).toBe(true);
    expect(isSameOrInside("/a", "/a/b/x.tif")).toBe(true);
    expect(isSameOrInside("/a", "/ab")).toBe(false);
  });
});

describe("foldersTo", () => {
  it("leads from the open folder to the file, and nowhere without one", () => {
    expect(foldersTo(["/b", "/a"], "/a/c/d/x.tif")).toEqual([
      "/a",
      "/a/c",
      "/a/c/d",
    ]);
    expect(foldersTo(["/b"], "/a/x.tif")).toEqual([]);
  });
});

describe("isHiddenName", () => {
  it.each([
    [".raw", true],
    ["$RECYCLE.BIN", true],
    ["System Volume Information", true],
    ["a.png", false],
  ])("%s: %s", (name, expected) => {
    expect(isHiddenName(name)).toBe(expected);
  });
});

describe("isTreeFile", () => {
  it.each([
    [["/p"], "/p/a.png", true],
    [["/p"], "/p/s/a.png", true],
    [["/p"], "/p/.h/a.png", false],
    [["/p"], "/p/.h/s/a.png", false],
    [["/p"], "/p/.a.png", false],
    [["/p"], "/q/a.png", false],
    [["/p/.h"], "/p/.h/a.png", true],
    [["/p/.h/s"], "/p/.h/s/a.png", true],
    [["/"], "/.h/a.png", false],
    [["D:\\"], "D:\\$RECYCLE.BIN\\a.png", false],
    [["D:\\"], "d:\\s\\a.png", true],
  ])("the tree of %j can have %s: %s", (folders, path, expected) => {
    expect(isTreeFile(folders, path)).toBe(expected);
  });
});
