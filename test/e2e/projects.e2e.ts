/** What keeps one project file from being overwritten by mistake. */

import { readFile, writeFile } from "node:fs/promises";
import type { Page } from "playwright-core";
import { expect, it } from "vitest";
import { tempDir } from "../helpers/temp-dir";
import { message, testedApp } from "../helpers/tested-app";

const at = tempDir("projects");
const {
  start,
  running,
  chooseFromMenu,
  startAgain,
  answerDialogs,
  answerQuestions,
  questions,
} = testedApp(() => at("user-data"));

const SAVE_AS = 0;
const CANCEL = 2;

async function setRows(page: Page, count: number): Promise<void> {
  const rows = page.getByRole("spinbutton", { name: "Rows" });
  await rows.fill(String(count));
  await rows.press("Enter");
}

async function saveNew(page: Page, name: string): Promise<void> {
  await answerDialogs(at(name));
  await chooseFromMenu("File", "Save As…");
  await message(page, "Project saved");
}

const rowsIn = async (name: string): Promise<number> =>
  (JSON.parse(await readFile(at(name), "utf8")) as { state: { rows: number } })
    .state.rows;

it(
  "shows the window that is there when the app is started again",
  {
    timeout: 30_000,
  },
  async () => {
    await start();
    await running().evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]!.minimize(),
    );
    expect(await startAgain()).toBe(0);
    await expect
      .poll(() =>
        running().evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows().map((window) => window.isMinimized()),
        ),
      )
      .toEqual([false]);
  },
);

it("asks before it overwrites a project that changed on disk", async () => {
  const page = await start();
  await setRows(page, 3);
  await saveNew(page, "fig.mosaic");

  const text = await readFile(at("fig.mosaic"), "utf8");
  await writeFile(at("fig.mosaic"), text.replace('"rows": 3', '"rows": 7'));
  await setRows(page, 4);
  await answerQuestions(CANCEL);
  await chooseFromMenu("File", "Save");
  await expect
    .poll(questions)
    .toEqual([
      '"fig.mosaic" was changed on disk since you opened or saved it.',
    ]);
  expect(await rowsIn("fig.mosaic")).toBe(7);

  await answerQuestions(SAVE_AS);
  await answerDialogs(at("copy.mosaic"));
  await chooseFromMenu("File", "Save");
  await message(page, "Project saved");
  expect(await rowsIn("fig.mosaic")).toBe(7);
  expect(await rowsIn("copy.mosaic")).toBe(4);
});

it("gives a command right after New to the new tab, on a slow computer too", async () => {
  const page = await start();
  await saveNew(page, "first.mosaic");
  await answerDialogs(at("second.mosaic"));
  const devTools = await page.context().newCDPSession(page);
  await devTools.send("Emulation.setCPUThrottlingRate", { rate: 8 });
  await chooseFromMenu("File", "New");
  await chooseFromMenu("File", "Save As…");
  await message(page, "Project saved");
  expect(await page.getByRole("tab").allTextContents()).toEqual([
    "first.mosaic",
    "second.mosaic",
  ]);
});

it("doesn't save over the project of another tab", async () => {
  const page = await start();
  await setRows(page, 3);
  await saveNew(page, "a.mosaic");
  await chooseFromMenu("File", "New");
  await answerDialogs(at("a.mosaic"));
  await chooseFromMenu("File", "Save As…");
  await message(
    page,
    "Save failed: a.mosaic is open in another tab. Close that tab first, or choose another name.",
  );
  expect(await rowsIn("a.mosaic")).toBe(3);
});

it("goes to the tab that has the project, in whatever capitals it is chosen", async () => {
  const page = await start();
  await saveNew(page, "plate.mosaic");
  await chooseFromMenu("File", "New");
  await answerDialogs(at("PLATE.mosaic"));
  await chooseFromMenu("File", "Open…");
  await page
    .getByRole("tab", { name: "plate.mosaic", exact: true, selected: true })
    .waitFor();
  expect(await page.getByRole("tab").count()).toBe(2);
});
