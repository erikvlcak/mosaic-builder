import { chmod, mkdir, symlink, utimes, writeFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { listFolder, missingFolders } from "../../src/main/folders/list-folder";
import { tempDir } from "../helpers/temp-dir";

const at = tempDir("list");

// Windows has no permission bits: after `chmod 000` a folder reads as before.
const itWithPermissions = it.skipIf(process.platform === "win32");

async function names(folder: string): Promise<string[]> {
  const listing = await listFolder(folder);
  if (!listing.ok) throw new Error(listing.reason);
  return listing.entries.map((entry) => entry.name);
}

describe("listFolder", () => {
  it("gives subfolders first, then images, each in natural order", async () => {
    await mkdir(at("order/day 10/deeper"), { recursive: true });
    await mkdir(at("order/Day 9"));
    for (const name of ["img10.png", "IMG2.TIF", "img1.jpeg", "b.jpg"]) {
      await writeFile(at(`order/${name}`), "");
    }
    expect(await names(at("order"))).toEqual([
      "Day 9",
      "day 10",
      "b.jpg",
      "img1.jpeg",
      "IMG2.TIF",
      "img10.png",
    ]);
  });

  it("says where an entry is, its type, and which version of the file it saw", async () => {
    await mkdir(at("entry/raw"), { recursive: true });
    await writeFile(at("entry/cells.tif"), "12345");
    await utimes(at("entry/cells.tif"), 1000, 2000);
    expect(await listFolder(at("entry"))).toEqual({
      ok: true,
      entries: [
        { kind: "folder", name: "raw", path: at("entry/raw") },
        {
          kind: "image",
          name: "cells.tif",
          path: at("entry/cells.tif"),
          mime: "image/tiff",
          stamp: { bytes: 5, mtimeMs: 2_000_000 },
        },
      ],
    });
  });

  it("leaves out hidden files, system folders and other types", async () => {
    for (const name of [
      ".cache",
      "$Recycle.Bin",
      "System Volume Information",
    ]) {
      await mkdir(at(`mixed/${name}`), { recursive: true });
    }
    for (const name of ["._a.png", "notes.docx", "scan.gif", "png", "a.png"]) {
      await writeFile(at(`mixed/${name}`), "");
    }
    expect(await names(at("mixed"))).toEqual(["a.png"]);
  });

  it("takes a link for what it points to, and leaves out a broken one", async () => {
    await mkdir(at("links"));
    await mkdir(at("elsewhere"));
    await writeFile(at("elsewhere/a.png"), "123");
    await symlink(at("elsewhere"), at("links/folder"));
    await symlink(at("elsewhere/a.png"), at("links/image.png"));
    await symlink(at("elsewhere/gone.png"), at("links/broken.png"));
    expect(await listFolder(at("links"))).toMatchObject({
      ok: true,
      entries: [
        { kind: "folder", name: "folder", path: at("links/folder") },
        {
          kind: "image",
          name: "image.png",
          stamp: { bytes: 3 },
          realPath: at("elsewhere/a.png"),
        },
      ],
    });
    expect(await listFolder(at("links/folder"))).toMatchObject({
      entries: [
        { path: at("links/folder/a.png"), realPath: at("elsewhere/a.png") },
      ],
    });
  });

  it("says that a folder is gone, also when a file has its place", async () => {
    await writeFile(at("file.png"), "");
    const missing = { ok: false, reason: "missing" };
    expect(await listFolder(at("gone"))).toEqual(missing);
    expect(await listFolder(at("file.png"))).toEqual(missing);
  });

  itWithPermissions("says that a folder can't be read", async () => {
    await mkdir(at("locked"));
    await chmod(at("locked"), 0o000);
    expect(await listFolder(at("locked"))).toEqual({
      ok: false,
      reason: "unreadable",
    });
  });
});

describe("missingFolders", () => {
  it("gives those that are gone", async () => {
    await mkdir(at("there"));
    await writeFile(at("a-file"), "");
    const folders = ["there", "no-more", "a-file"].map((name) => at(name));
    expect(await missingFolders(folders)).toEqual([
      at("no-more"),
      at("a-file"),
    ]);
  });

  itWithPermissions("leaves out those that can't be read", async () => {
    await mkdir(at("shut/inner"), { recursive: true });
    await chmod(at("shut"), 0o000);
    const missing = await missingFolders([at("shut"), at("shut/inner")]);
    await chmod(at("shut"), 0o700);
    expect(missing).toEqual([]);
  });
});
