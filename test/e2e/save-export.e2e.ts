/**
 * What a user can't do without, in the built app: place a picture, save,
 * export, open again. It is here for the system's own file rules, which the unit
 * tests don't meet, so CI runs it on Windows, where the app is mainly used.
 */

import { mkdir, readFile, readdir, rename } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import {
  _electron,
  type ElectronApplication,
  type Page,
} from "playwright-core";
import sharp from "sharp";
import { afterEach, beforeAll, expect, it } from "vitest";
import { tempDir } from "../helpers/temp-dir";

const ROOT = path.resolve(__dirname, "../..");
// Outside Electron, its package gives the path of the program.
const ELECTRON = createRequire(__filename)("electron") as unknown as string;

const at = tempDir("e2e");
// A space and an accent, as real folders have them.
const inFigure = (name: string): string => at(path.join("Pokus č. 1", name));

let app: ElectronApplication | undefined;

beforeAll(async () => {
  await mkdir(inFigure(""), { recursive: true });
  await sharp({
    create: { width: 800, height: 600, channels: 3, background: "#c80000" },
  })
    .png()
    .toFile(inFigure("cells.png"));
});

// Only after a failure is it still running. Closing it would then wait for ever
// for an answer about unsaved changes.
afterEach(() => {
  app?.process().kill("SIGKILL");
});

async function quit(): Promise<void> {
  await app!.close();
  app = undefined;
}

async function start(): Promise<Page> {
  app = await _electron.launch({
    executablePath: ELECTRON,
    args: [`--user-data-dir=${at("user-data")}`, ROOT],
  });
  const page = await app.firstWindow();
  await page.getByRole("tab").first().waitFor();
  return page;
}

/** The system's dialogs can't be clicked, so the next ones answer with this. */
async function answerDialogs(filePath: string): Promise<void> {
  await app!.evaluate(({ dialog }, answer) => {
    dialog.showOpenDialog = () =>
      Promise.resolve({ canceled: false, filePaths: [answer] });
    dialog.showSaveDialog = () =>
      Promise.resolve({ canceled: false, filePath: answer });
  }, filePath);
}

async function chooseFromFileMenu(label: string): Promise<void> {
  await app!.evaluate(({ BrowserWindow, Menu }, wanted) => {
    const file = Menu.getApplicationMenu()?.items.find(
      (item) => item.label === "File",
    );
    const item = file?.submenu?.items.find((i) => i.label === wanted);
    if (item === undefined) throw new Error(`File has no "${wanted}"`);
    // Electron types it as any function.
    const click = item.click as (event: undefined, window?: object) => void;
    click(undefined, BrowserWindow.getAllWindows()[0]);
  }, label);
}

/** The messages go after a few seconds; the next step may show the same one. */
async function message(page: Page, text: string): Promise<void> {
  const shown = page.getByText(text, { exact: true });
  await shown.waitFor();
  await shown.waitFor({ state: "detached" });
}

async function middleOf(file: string): Promise<number[]> {
  const { width, height } = await sharp(file).metadata();
  // As in the unit tests: @types/node lacks the generic Buffer sharp's types name.
  const pixel = (await sharp(file)
    .extract({
      left: Math.round(width / 2),
      top: Math.round(height / 2),
      width: 1,
      height: 1,
    })
    .removeAlpha()
    .raw()
    .toBuffer()) as Buffer;
  return [...pixel];
}

it("saves a figure, exports it, and opens it again after a restart", async () => {
  const picture = inFigure("cells.png");
  const project = inFigure("fig.mosaic");
  let page = await start();

  // One panel, so that the middle of the figure is the picture.
  for (const name of ["Rows", "Columns"]) {
    const field = page.getByRole("spinbutton", { name });
    await field.fill("1");
    await field.press("Enter");
  }
  await answerDialogs(picture);
  await page.getByRole("button", { name: /^Add image to panel/ }).click();
  await page.locator("[data-panel-id][data-interactive=panel]").waitFor();

  await answerDialogs(project);
  await chooseFromFileMenu("Save As…");
  await message(page, "Project saved");
  const saved = JSON.parse(await readFile(project, "utf8")) as {
    state: { pool: { filePath: string; relPath?: string }[] };
  };
  expect(saved.state.pool).toMatchObject([
    { filePath: picture, relPath: "./cells.png" },
  ]);

  // Over the file that is there: Windows refuses that while something holds it.
  await chooseFromFileMenu("Save");
  await message(page, "Project saved");

  await answerDialogs(inFigure("fig.png"));
  for (let round = 0; round < 2; round++) {
    await chooseFromFileMenu("Export as PNG…");
    await message(page, "Saved fig.png");
  }
  expect(await middleOf(inFigure("fig.png"))).toEqual([200, 0, 0]);

  // The app must not keep a picture open, or Windows would lock it.
  await rename(picture, inFigure("moved.png"));
  await rename(inFigure("moved.png"), picture);

  await quit();
  page = await start();
  await answerDialogs(project);
  await chooseFromFileMenu("Open…");
  await message(page, "Loaded fig.mosaic");
  await answerDialogs(inFigure("fig.tif"));
  await chooseFromFileMenu("Export as TIFF…");
  await message(page, "Saved fig.tif");
  expect(await middleOf(inFigure("fig.tif"))).toEqual([200, 0, 0]);
  await quit();

  expect((await readdir(inFigure(""))).sort()).toEqual([
    "cells.png",
    "fig.mosaic",
    "fig.png",
    "fig.tif",
  ]);
});
