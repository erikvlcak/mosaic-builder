/** Labels on a picture that is flipped or drawn larger, with real fonts. */

import { writeFile } from "node:fs/promises";
import sharp from "sharp";
import { expect, it } from "vitest";
import { initialFigureState } from "../../src/renderer/model/figure-state";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import { toMosaicFile } from "../../src/renderer/model/serialize";
import { CANVAS, image } from "../helpers/figures";
import { pixelsOf } from "../helpers/image-pixels";
import { tempDir } from "../helpers/temp-dir";
import { testedApp } from "../helpers/tested-app";

const at = tempDir("labels");
const { start, chooseFromMenu, answerDialogs } = testedApp(() =>
  at("user-data"),
);

/** Two pictures side by side, the first white and the second green. */
async function writeProject(): Promise<void> {
  const blank = initialFigureState();
  const names = ["white", "green"];
  await Promise.all(
    names.map((background) =>
      sharp({ create: { width: 800, height: 400, channels: 3, background } })
        .png()
        .toFile(at(`${background}.png`)),
    ),
  );
  const state = {
    ...blank,
    pool: names.map((name) => ({
      ...image(name),
      filePath: at(`${name}.png`),
      width: 800,
      height: 400,
    })),
    panels: blank.panels.map((panel, i) =>
      i < 2
        ? { ...panel, imageId: names[i]!, transform: DEFAULT_TRANSFORM }
        : panel,
    ),
    globalStyle: {
      ...blank.globalStyle,
      letters: { ...blank.globalStyle.letters, enabled: false },
    },
  };
  const file = toMosaicFile({ state, canvas: CANVAS, appVersion: "0.1.0" });
  await writeFile(at("fig.mosaic"), JSON.stringify(file));
}

/** The first and last column with something dark, as parts of the width. */
async function darkColumns(file: string): Promise<[number, number]> {
  const { width, height, at: pixel } = await pixelsOf(file);
  let [first, last] = [width, 0];
  // The empty panels in the lower half have a frame. No letter is as thin as
  // the step.
  for (let y = 0; y < height * 0.45; y += 2) {
    for (let x = 0; x < width; x += 2) {
      if (pixel(x, y).some((value) => value > 40)) continue;
      first = Math.min(first, x);
      last = Math.max(last, x);
    }
  }
  return [first / width, last / width];
}

it("stay on their picture, and are hidden while their spot is out of view", async () => {
  await writeProject();
  const page = await start();
  page.setDefaultTimeout(5000);
  await answerDialogs(at("fig.mosaic"));
  await chooseFromMenu("File", "Open…");
  const white = page.locator("[data-panel-id][data-interactive=panel]").first();
  await white.waitFor();
  const layer = page.getByTestId("annotation-layer");
  const labels = page.locator(
    '[data-testid^="anno-hit-"]:not([data-testid*="letter"])',
  );
  const figure = (await layer.boundingBox())!;
  const point = (x: number, y: number) => ({
    x: (x / CANVAS.widthPx) * figure.width,
    y: (y / CANVAS.heightPx) * figure.height,
  });
  async function exported(name: string): Promise<[number, number]> {
    await answerDialogs(at(name));
    await chooseFromMenu("File", "Export as PNG…");
    await page.getByText(new RegExp(`^Saved ${name}`)).waitFor();
    return darkColumns(at(name));
  }

  await page.getByTestId("anno-tool-text").click();
  await layer.click({ position: point(16, 150) });
  await page.getByTestId("anno-text-input").waitFor();
  await page.keyboard.type("Mitochondria, stained");
  await page.keyboard.press("Enter");
  await expect.poll(() => labels.count()).toBe(1);
  const [left] = await exported("before.png");
  expect(left).toBeLessThan(0.05);

  // Its middle is tied to the picture: flipped, it ends where it started.
  const spot = point(300, 220);
  await page.mouse.click(figure.x + spot.x, figure.y + spot.y);
  await page.keyboard.press("h");
  const [, right] = await exported("flipped.png");
  expect(right).toBeGreaterThan(0.44);
  expect(right).toBeLessThan(0.497);

  // Filled, the panel shows the middle of the picture only.
  const note = page.getByTestId("labels-out-of-view");
  await page.getByLabel("Fit", { exact: true }).selectOption("cover");
  await note.waitFor();
  expect(await labels.count()).toBe(0);
  const [none] = await exported("filled.png");
  expect(none).toBe(1);

  await page.getByTestId("undo-btn").click();
  await note.waitFor({ state: "detached" });
  await labels.first().click();
  await page.getByTestId("redo-btn").click();
  await expect.poll(() => labels.count()).toBe(0);
  // It was selected, but nobody sees what Delete would take out.
  await note.waitFor();
});
