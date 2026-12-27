import { mkdir, writeFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import { onDisk } from "../../src/main/disk/disk";
import { DriveSilentError } from "../../src/main/disk/silent";
import { guardFolders, guardHelper } from "../../src/main/guarded-reads";
import type { ImageHelper } from "../../src/main/images/helper-host";
import { tempDir } from "../helpers/temp-dir";

const at = tempDir("guarded");
const refused = (filePath: string) =>
  filePath.includes("share") ? "lab" : null;

describe("reads of a server that the user hasn't chosen", () => {
  it("never reach the image reader, and the file counts as missing", async () => {
    const answer = vi.fn(() => Promise.resolve({} as never));
    const helper: ImageHelper = {
      probe: answer,
      loadCopy: answer,
      preview: answer,
    };
    const guarded = guardHelper(helper, refused);
    const missing = expect.objectContaining({ code: "missing" }) as unknown;
    const share = "\\\\lab\\share\\a.png";
    await expect(guarded.probe(share, "image/png")).rejects.toEqual(missing);
    await expect(guarded.loadCopy(share, "image/png")).rejects.toEqual(missing);
    await expect(guarded.preview(share, "image/png", 9)).rejects.toEqual(
      missing,
    );
    expect(answer).not.toHaveBeenCalled();
    await guarded.preview("C:\\a.png", "image/png", 9);
    expect(answer).toHaveBeenCalledWith("C:\\a.png", "image/png", 9);
  });

  it("find no folder there, whatever the disk says", async () => {
    const share = at("share");
    const own = at("own");
    await mkdir(share);
    await mkdir(own);
    await writeFile(at("own/a.png"), "");
    const folders = guardFolders(refused);
    expect(await folders.list(share)).toEqual({ ok: false, reason: "missing" });
    expect((await folders.list(own)).ok).toBe(true);
    expect(await folders.missing([share, own, at("gone")])).toEqual([
      share,
      at("gone"),
    ]);
  });
});

it("a folder whose drive doesn't answer can't be read, but isn't gone", async () => {
  const silent = () => Promise.reject(new DriveSilentError());
  const folders = guardFolders(() => null, {
    ...onDisk,
    listFolder: silent,
    stat: silent,
  });
  expect(await folders.list("/dead")).toEqual({
    ok: false,
    reason: "unreadable",
  });
  expect(await folders.missing(["/dead"])).toEqual([]);
});
