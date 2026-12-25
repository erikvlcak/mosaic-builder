import { mkdir, writeFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
  labelFolders,
  recentFolders,
} from "../../src/main/folders/recent-folders";
import { tempDir } from "../helpers/temp-dir";

const at = tempDir("recent");

function labels(folders: string[]): string[] {
  return labelFolders(folders).map((folder) => folder.label);
}

describe("labelFolders", () => {
  it("shows a folder's name alone while no other one has it", () => {
    expect(labels(["/data/figure 1", "/data/figure 2"])).toEqual([
      "figure 1",
      "figure 2",
    ]);
  });

  it("adds the parent to folders of the same name, and as many more as it takes", () => {
    expect(
      labels([
        "/data/figure 1/images",
        "/2024/figure 2/images",
        "/2025/figure 2/images",
        "/images",
        "/data/raw",
      ]),
    ).toEqual([
      "images — figure 1",
      "images — 2024/figure 2",
      "images — 2025/figure 2",
      "images — /",
      "raw",
    ]);
  });

  it("sees that two names are the same when the disk spells them differently", () => {
    expect(labels(["/a/sn\u00edmky", "/b/sni\u0301mky"])).toEqual([
      "sn\u00edmky — a",
      "sn\u00edmky — b",
    ]);
  });

  it("doesn't tell a folder apart from itself in another spelling", () => {
    expect(labels(["/a/sn\u00edmky", "/a/sni\u0301mky"])).toEqual([
      "sn\u00edmky",
      "sn\u00edmky",
    ]);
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
