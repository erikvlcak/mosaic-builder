/** A scale bar that is longer than the picture it lies on. */

import { readdir, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { expect, it } from "vitest";
import { toMosaicFile } from "../../src/renderer/model/serialize";
import { tempDir } from "../helpers/temp-dir";
import { CANVAS, figureWithScaleBar } from "../helpers/figures";
import { testedApp } from "../helpers/tested-app";

const at = tempDir("scale-bar");
const { start, chooseFromMenu, answerDialogs } = testedApp(() =>
  at("user-data"),
);

it("stops the export until the bar fits", async () => {
  await sharp({
    create: { width: 200, height: 150, channels: 3, background: "#101010" },
  })
    .png()
    .toFile(at("cells.png"));
  // The picture is 40 µm wide, the bar 50.
  const file = toMosaicFile({
    state: figureWithScaleBar(at("cells.png"), 200, 150),
    canvas: CANVAS,
    appVersion: "0.1.0",
  });
  await writeFile(at("fig.mosaic"), JSON.stringify(file));

  const page = await start();
  await answerDialogs(at("fig.mosaic"));
  await chooseFromMenu("File", "Open…");
  await page.getByText("Loaded fig.mosaic", { exact: true }).waitFor();
  await page.locator("[data-panel-id][data-interactive=panel]").waitFor();

  await answerDialogs(at("fig.png"));
  await chooseFromMenu("File", "Export as PNG…");
  await page
    .getByText(/^Export stopped: the scale bar of 50 µm on panel A/)
    .waitFor();
  expect(await readdir(at(""))).not.toContain("fig.png");

  await page.getByRole("button", { name: "Scale bar too long" }).click();
  await page.getByLabel("Length").fill("20");
  await chooseFromMenu("File", "Export as PNG…");
  await page.getByText(/^Saved fig\.png/).waitFor();
  expect(await readdir(at(""))).toContain("fig.png");
});
