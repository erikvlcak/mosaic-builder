/** A picture that is replaced on disk while its typed scale is in use. */

import { readdir, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { expect, it } from "vitest";
import { toMosaicFile } from "../../src/renderer/model/serialize";
import { tempDir } from "../helpers/temp-dir";
import { CANVAS, figureWithScaleBar } from "../helpers/figures";
import { testedApp } from "../helpers/tested-app";

const at = tempDir("changed");
const { start, chooseFromMenu, answerDialogs, answerQuestions, questions } =
  testedApp(() => at("user-data"));

const CANCEL = 0;

const writePicture = (width: number, height: number): Promise<unknown> =>
  sharp({ create: { width, height, channels: 3, background: "#c80000" } })
    .png()
    .toFile(at("cells.png"));

it("asks about the scale before it exports a picture of another size", async () => {
  await writePicture(800, 600);
  const file = toMosaicFile({
    state: figureWithScaleBar(at("cells.png"), 800, 600),
    canvas: CANVAS,
    appVersion: "0.1.0",
  });
  await writeFile(at("fig.mosaic"), JSON.stringify(file));

  const page = await start();
  await answerDialogs(at("fig.mosaic"));
  await chooseFromMenu("File", "Open…");
  await page.getByText("Loaded fig.mosaic", { exact: true }).waitFor();
  await page.locator("[data-panel-id][data-interactive=panel]").waitFor();

  await writePicture(400, 300);
  await answerDialogs(at("fig.png"));
  await chooseFromMenu("File", "Export as PNG…");
  await page
    .getByText(/^cells\.png changed on disk since you added it\. It has been/)
    .waitFor();
  await page.getByRole("button", { name: "Check scale" }).waitFor();
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });

  await answerQuestions(CANCEL);
  await chooseFromMenu("File", "Export as PNG…");
  await expect
    .poll(questions)
    .toEqual(["The scale bar of cells.png may be wrong."]);
  expect(await readdir(at(""))).not.toContain("fig.png");
});
