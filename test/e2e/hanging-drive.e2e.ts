import { execFileSync } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { tempDir } from "../helpers/temp-dir";
import { message, testedApp } from "../helpers/tested-app";

const at = tempDir("hanging");
const { start, quit, chooseFromMenu, answerDialogs } = testedApp(() =>
  at("user-data"),
);

// Reading a pipe that nobody writes to hangs, as on a drive that is gone.
it.skipIf(process.platform === "win32")(
  "saves, opens a folder and quits while more reads hang than Node has threads",
  async () => {
    const page = await start();
    await mkdir(at("images"));
    for (let i = 0; i < 6; i++) {
      const pipe = at(`${i}.mosaic`);
      execFileSync("mkfifo", [pipe]);
      await answerDialogs(pipe);
      await chooseFromMenu("File", "Open…");
    }
    await answerDialogs(at("images"));
    await page.getByRole("button", { name: "Open folder…" }).first().click();
    await page.getByText("No images", { exact: false }).first().waitFor();

    await answerDialogs(at("own.mosaic"));
    await chooseFromMenu("File", "Save As…");
    await message(page, "Project saved");
    expect(await readFile(at("own.mosaic"), "utf8")).toContain("schemaVersion");
    await quit();
  },
);
