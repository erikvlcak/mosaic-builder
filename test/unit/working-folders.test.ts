import { expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  makeWorkingFolder,
  removeLeftovers,
} from "../../src/main/working-folders";
import { tempDir } from "../helpers/temp-dir";

const inDir = tempDir("working-folders");

it("removes the folders of processes that are gone, and nothing else", async () => {
  const { pid: gone } = spawnSync(process.execPath, ["-e", ""]);
  const left = [`mosaic-export-${gone}-abc`, `mosaic-picture-${gone}-abc`];
  for (const name of [...left, "mosaic-export-notes", "other"]) {
    await mkdir(inDir(name));
    await writeFile(inDir(path.join(name, "figure.tif")), "pixels");
  }
  const running = await makeWorkingFolder(inDir(""), "export");

  await removeLeftovers(inDir(""));

  expect((await readdir(inDir(""))).sort()).toEqual(
    [path.basename(running), "mosaic-export-notes", "other"].sort(),
  );
});

it("is no trouble when the temporary folder can't be read", async () => {
  await expect(removeLeftovers(inDir("no-such"))).resolves.toBeUndefined();
});
