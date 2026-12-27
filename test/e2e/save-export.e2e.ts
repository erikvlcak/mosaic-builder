/**
 * What a user can't do without, in the built app: place a picture, save,
 * export, open again. It is here for the system's own file rules, which the unit
 * tests don't meet, so CI runs it on Windows, where the app is mainly used.
 */

import { mkdir, readFile, readdir, rename } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { beforeAll, expect, it } from "vitest";
import { pixelsOf } from "../helpers/image-pixels";
import { tempDir } from "../helpers/temp-dir";
import { message, testedApp } from "../helpers/tested-app";

const at = tempDir("e2e");
// A space and an accent, as real folders have them.
const inFigure = (name: string): string => at(path.join("Pokus č. 1", name));

const { start, quit, chooseFromMenu, answerDialogs } = testedApp(() =>
  at("user-data"),
);

beforeAll(async () => {
  await mkdir(inFigure(""), { recursive: true });
  await sharp({
    create: { width: 800, height: 600, channels: 3, background: "#c80000" },
  })
    .png()
    .toFile(inFigure("cells.png"));
});

const chooseFromFileMenu = (label: string): Promise<void> =>
  chooseFromMenu("File", label);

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

  // Not over a picture that the figure shows.
  const before = await readFile(picture);
  await answerDialogs(picture);
  await chooseFromFileMenu("Export as PNG…");
  await message(page, /cells\.png is a picture of an open figure/);
  expect((await readFile(picture)).equals(before)).toBe(true);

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

// Its working copy is 20 px wide instead of 20.48, which moved it by 2.4 % of
// its length.
it("shows the same part of a long image in the editor and in the file", async () => {
  const lane = inFigure("lane.png");
  const rows = Buffer.alloc(60 * 6000);
  for (let i = 0; i < rows.length; i++) {
    rows[i] = 5 + Math.floor(i / 60 / 25);
  }
  await sharp(rows, { raw: { width: 60, height: 6000, channels: 1 } })
    .png()
    .toFile(lane);
  const page = await start();
  await answerDialogs(lane);
  await page
    .getByRole("button", { name: /^Add image to panel/ })
    .first()
    .click();
  const panel = page.locator("[data-panel-id][data-interactive=panel]");
  await panel.waitFor();
  await page.getByLabel("Fit", { exact: true }).selectOption("cover");
  await panel.dblclick();
  const box = (await panel.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 40; i++) await page.mouse.wheel(0, -2000);
  await page.keyboard.press("Escape");

  const shown = await page
    .locator("canvas")
    .first()
    .evaluate((canvas: HTMLCanvasElement) => {
      const ctx = canvas.getContext("2d")!;
      const { width, height } = canvas;
      // The middle of the first panel's width, near its top.
      return [0.1, 0.25, 0.4].map(
        (y) => ctx.getImageData(width * 0.25, height * y, 1, 1).data[0]!,
      );
    });
  await answerDialogs(inFigure("lane-figure.png"));
  await chooseFromFileMenu("Export as PNG…");
  await message(page, /^Saved lane-figure\.png/);
  const {
    width,
    height,
    at: pixel,
  } = await pixelsOf(inFigure("lane-figure.png"));
  const exported = [0.1, 0.25, 0.4].map(
    (y) => pixel(Math.floor(width * 0.25), Math.floor(height * y))[0]!,
  );
  exported.forEach((value, i) => {
    expect(Math.abs(value - shown[i]!)).toBeLessThanOrEqual(1);
  });
});
