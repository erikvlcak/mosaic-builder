import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { onDisk, type Disk } from "../../src/main/disk/disk";
import { DriveSilentError } from "../../src/main/disk/silent";
import { showInFolder } from "../../src/main/show-in-folder";

const file = path.join(path.sep, "pics", "a.png");

function show(stat: Disk["stat"], server: string | null = null) {
  const showItem = vi.fn();
  const said = showInFolder(file, {
    refused: () => server,
    disk: { ...onDisk, stat },
    showItem,
  });
  return { said, showItem };
}

describe("showInFolder", () => {
  it("shows what is there, and says nothing", async () => {
    const { said, showItem } = show(() =>
      Promise.resolve({ kind: "file", bytes: 1, mtimeMs: 1 }),
    );
    expect(await said).toBeNull();
    expect(showItem.mock.calls).toEqual([[file]]);
  });

  it("says that a file is gone, and where it was", async () => {
    const { said, showItem } = show(() =>
      Promise.reject(Object.assign(new Error("no"), { code: "ENOENT" })),
    );
    expect(await said).toBe(
      `a.png is no longer in ${path.join(path.sep, "pics")}.`,
    );
    expect(showItem).not.toHaveBeenCalled();
  });

  it("says that a drive doesn't answer", async () => {
    const { said, showItem } = show(() =>
      Promise.reject(new DriveSilentError()),
    );
    expect(await said).toBe("a.png can't be shown: the drive doesn't answer.");
    expect(showItem).not.toHaveBeenCalled();
  });

  it("leaves a file that can't be asked about to the system", async () => {
    const { said, showItem } = show(() =>
      Promise.reject(Object.assign(new Error("no"), { code: "EACCES" })),
    );
    expect(await said).toBeNull();
    expect(showItem).toHaveBeenCalled();
  });

  it("asks no server that the user hasn't chosen anything on", async () => {
    const stat = vi.fn<Disk["stat"]>();
    const { said, showItem } = show(stat, "nas");
    expect(await said).toBe(
      "a.png can't be shown: it is on the server nas, which you haven't opened anything from.",
    );
    expect(stat).not.toHaveBeenCalled();
    expect(showItem).not.toHaveBeenCalled();
  });
});
