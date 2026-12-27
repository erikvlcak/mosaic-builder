/** Who gets the keys while a window lies over the figure, with the real focus. */

import { writeFile } from "node:fs/promises";
import sharp from "sharp";
import { expect, it } from "vitest";
import { toMosaicFile } from "../../src/renderer/model/serialize";
import { CANVAS, figureWithScaleBar } from "../helpers/figures";
import { tempDir } from "../helpers/temp-dir";
import { testedApp } from "../helpers/tested-app";

const at = tempDir("windows");
const { start, answerDialogs, chooseFromMenu } = testedApp(() =>
  at("user-data"),
);

it("gives the keys to the window, and Undo to the field being typed in", async () => {
  await sharp({
    create: { width: 200, height: 150, channels: 3, background: "#369" },
  }).toFile(at("cells.png"));
  const file = toMosaicFile({
    state: figureWithScaleBar(at("cells.png"), 200, 150),
    canvas: CANVAS,
    appVersion: "0.1.0",
  });
  await writeFile(at("fig.mosaic"), JSON.stringify(file));
  const page = await start();
  page.setDefaultTimeout(5000);
  await answerDialogs(at("fig.mosaic"));
  await chooseFromMenu("File", "Open…");
  const panel = page.locator("[data-panel-id][data-interactive=panel]");
  await panel.waitFor();
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const crop = page.getByRole("dialog", { name: "Crop image" });
  const calibration = page.getByRole("dialog", { name: "Calibrate scale" });
  const dirty = page.getByTestId("doc-dirty");

  // From the right-click menu nothing has the focus afterwards.
  await panel.click({ button: "right", position: { x: 20, y: 20 } });
  await page.getByRole("menuitem", { name: "Crop…" }).click();
  await crop.waitFor();
  for (const key of ["r", "Backspace", "ArrowRight", "0"]) {
    await page.keyboard.press(key);
  }
  await page.keyboard.press("Escape");
  await crop.waitFor({ state: "detached" });
  expect(await dirty.count()).toBe(0);

  await button("Crop…").click();
  await crop.getByLabel("Aspect").selectOption("16:9");
  await crop.getByLabel("Aspect").evaluate((el) => {
    (el as HTMLElement).blur();
  });
  await crop.focus();
  await page.keyboard.press("Enter");
  await crop.waitFor({ state: "detached" });
  await page.getByTestId("crop-badge-0-0").waitFor();
  expect(await page.getByTestId("frame-chrome").count()).toBe(0);

  await page.getByRole("button", { name: /^Calibrate|^Recalibrate/ }).click();
  const picture = page.getByTestId("calibration-canvas");
  await picture.click({ position: { x: 20, y: 20 } });
  await picture.click({ position: { x: 120, y: 20 } });
  const length = page.getByTestId("calibration-length");
  // Straight after the second point, as one goes on by hand.
  await page.keyboard.type("50");
  expect(await length.inputValue()).toBe("50");
  await chooseFromMenu("Edit", "Undo");
  await expect.poll(() => length.inputValue()).not.toBe("50");
  // With the focus on no field, Undo has nothing to take back.
  await length.fill("70");
  await calibration.focus();
  await chooseFromMenu("Edit", "Undo");
  await page.getByTestId("calibration-cancel").focus();
  expect(await length.inputValue()).toBe("70");
  await page.keyboard.press("Space");
  await calibration.waitFor({ state: "detached" });
  await page.getByTestId("crop-badge-0-0").waitFor();
});
