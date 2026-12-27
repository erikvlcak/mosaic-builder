import { readFile, writeFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import { replaceFile } from "../../src/main/replace-file";
import { tempDir } from "../helpers/temp-dir";

const at = tempDir("replace");

const refusal = (code: string): Error =>
  Object.assign(new Error(code), { code });

/** Refuses as Windows does while another program holds the file. */
function heldFor(times: number, code = "EBUSY") {
  const rename = vi.fn(() => Promise.resolve());
  for (let i = 0; i < times; i++) rename.mockRejectedValueOnce(refusal(code));
  return rename;
}

describe("replaceFile", () => {
  it("puts the new file in the place of the old one", async () => {
    await writeFile(at("new"), "new");
    await writeFile(at("old"), "old");
    await replaceFile(at("new"), { path: at("old") });
    expect(await readFile(at("old"), "utf8")).toBe("new");
  });

  it.each(["EBUSY", "EPERM", "EACCES"])(
    "tries again after %s, which can pass in a moment",
    async (code) => {
      const rename = heldFor(2, code);
      await replaceFile("new", { path: "old" }, rename);
      expect(rename).toHaveBeenCalledTimes(3);
    },
  );

  it("gives up after about a second", async () => {
    const start = Date.now();
    await expect(
      replaceFile("new", { path: "old" }, heldFor(100)),
    ).rejects.toThrow("EBUSY");
    expect(Date.now() - start).toBeGreaterThan(500);
    expect(Date.now() - start).toBeLessThan(2500);
  });

  it("gives up at once when waiting can't help", async () => {
    const rename = heldFor(1, "ENOENT");
    await expect(replaceFile("new", { path: "old" }, rename)).rejects.toThrow(
      "ENOENT",
    );
    expect(rename).toHaveBeenCalledOnce();
  });
});
