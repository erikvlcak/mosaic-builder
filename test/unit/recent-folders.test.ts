import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  labelFolders,
  recentFolders,
} from "../../src/main/folders/recent-folders";
import { tempDir } from "../helpers/temp-dir";

const at = tempDir("recent");

// The labels are cut from paths as this system writes them.
const ROOT = path.sep === "\\" ? "C:\\" : "/";
const from = (...names: string[]): string => path.join(ROOT, ...names);

function labels(folders: string[]): string[] {
  return labelFolders(folders).map((folder) => folder.label);
}

describe("labelFolders", () => {
  it("shows a folder's name alone while no other one has it", () => {
    expect(
      labels([from("data", "figure 1"), from("data", "figure 2")]),
    ).toEqual(["figure 1", "figure 2"]);
  });

  it("adds the parent to folders of the same name, and as many more as it takes", () => {
    expect(
      labels([
        from("data", "figure 1", "images"),
        from("2024", "figure 2", "images"),
        from("2025", "figure 2", "images"),
        from("images"),
        from("data", "raw"),
      ]),
    ).toEqual([
      "images — figure 1",
      `images — ${path.join("2024", "figure 2")}`,
      `images — ${path.join("2025", "figure 2")}`,
      ROOT === "/" ? "images — /" : "images — C:",
      "raw",
    ]);
  });

  it("sees that two names are the same when the disk spells them differently", () => {
    expect(
      labels([from("a", "sn\u00edmky"), from("b", "sni\u0301mky")]),
    ).toEqual(["sn\u00edmky — a", "sn\u00edmky — b"]);
  });

  it("doesn't tell a folder apart from itself in another spelling", () => {
    expect(
      labels([from("a", "sn\u00edmky"), from("a", "sni\u0301mky")]),
    ).toEqual(["sn\u00edmky", "sn\u00edmky"]);
  });
});

describe("recentFolders", () => {
  it("keeps the order and leaves out what is no folder any more", async () => {
    await mkdir(at("b/images"), { recursive: true });
    await mkdir(at("a"));
    await writeFile(at("file"), "");
    expect(
      await recentFolders([
        at("b/images"),
        at("gone/images"),
        at("file"),
        at("a"),
      ]),
    ).toEqual([
      { path: at("b/images"), label: "images" },
      { path: at("a"), label: "a" },
    ]);
  });
});
