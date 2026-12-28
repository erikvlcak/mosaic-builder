/** Scale bars: one too long for its picture, and the way from no scale to a bar. */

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
  await page.getByTestId("anno-hit-bar").dblclick();
  await page.getByRole("dialog", { name: "Scale bar" }).waitFor();
  // The length is selected, so typing replaces it.
  await page.keyboard.type("20");
  await page.keyboard.press("Enter");
  await chooseFromMenu("File", "Export as PNG…");
  await page.getByText(/^Saved fig\.png/).waitFor();
  expect(await readdir(at(""))).toContain("fig.png");
});

it("places a bar in pixels, or measures a scale on the zoomed picture and places it with Enter", async () => {
  const [left, right] = [1850, 2150];
  await sharp({
    create: { width: 4000, height: 3000, channels: 3, background: "#777777" },
  })
    .composite([
      {
        input: {
          create: {
            width: right - left,
            height: 300,
            channels: 3,
            background: "#cc0000",
          },
        },
        left,
        top: 1350,
      },
    ])
    .png()
    .toFile(at("large.png"));
  const state = figureWithScaleBar(at("large.png"), 4000, 3000);
  const { calibration: _, ...image } = state.pool[0]!;
  const file = toMosaicFile({
    state: { ...state, pool: [image], annotations: [] },
    canvas: CANVAS,
    appVersion: "0.1.0",
  });
  await writeFile(at("large.mosaic"), JSON.stringify(file));

  const page = await start();
  await answerDialogs(at("large.mosaic"));
  await chooseFromMenu("File", "Open…");
  const panel = page.locator("[data-panel-id][data-interactive=panel]");
  await panel.waitFor();
  const panelBox = (await panel.boundingBox())!;
  const clickNearCorner = () =>
    page.mouse.click(
      panelBox.x + panelBox.width - 5,
      panelBox.y + panelBox.height - 5,
    );
  await page.getByTestId("anno-tool-scalebar").click();
  // Until the picture is loaded, a click only says that it isn't.
  const calibration = page.getByTestId("calibration-modal");
  await expect
    .poll(async () => {
      if ((await calibration.count()) === 0) await clickNearCorner();
      return calibration.count();
    })
    .toBe(1);

  const bars = page.locator(
    "[data-testid^=anno-hit-]:not([data-testid*=letter])",
  );
  await page.getByRole("button", { name: "Use pixels instead" }).click();
  await calibration.waitFor({ state: "detached" });
  // The picture is 4000 px wide, and a new bar takes up to a third of it.
  await page.getByRole("button", { name: "Scale bar, 1000 px" }).waitFor();
  expect(
    await page.getByTestId("anno-tool-scalebar").getAttribute("aria-pressed"),
  ).toBe("false");
  await page.getByTestId("undo-btn").click();
  await bars.waitFor({ state: "detached" });

  // The picture still has no scale, so the next bar asks again.
  await page.getByTestId("anno-tool-scalebar").click();
  await clickNearCorner();
  await calibration.waitFor();

  const picture = page.getByTestId("calibration-canvas");
  // The window opens with an animation, which scales it.
  await calibration.evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((a) => a.finished));
  });
  const fitted = (await picture.boundingBox())!;
  const cursor = {
    x: fitted.x + fitted.width * 0.5,
    y: fitted.y + fitted.height * 0.4,
  };
  await page.mouse.move(cursor.x, cursor.y);
  await page.keyboard.down("Control");
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, -100);
  await page.keyboard.up("Control");
  await expect
    .poll(async () => (await picture.boundingBox())!.width)
    .toBeGreaterThan(5 * fitted.width);
  const zoomed = (await picture.boundingBox())!;
  // The spot under the cursor stays there.
  expect((cursor.x - zoomed.x) / zoomed.width).toBeCloseTo(0.5, 2);
  expect((cursor.y - zoomed.y) / zoomed.height).toBeCloseTo(0.4, 2);

  const xOf = (px: number) => zoomed.x + (px / 4000) * zoomed.width;
  await page.mouse.click(xOf(left), cursor.y);
  await page.mouse.click(xOf(right), cursor.y);
  const result = await page.getByTestId("calibration-result").textContent();
  // A click lands on a whole px of the screen, here 1.4 px of the picture.
  expect(Math.abs(parseFloat(result!) - 300)).toBeLessThan(3);
  await page.getByTestId("calibration-length").fill("30");
  await page.keyboard.press("Enter");
  await calibration.waitFor({ state: "detached" });
  await bars.waitFor();

  await page.getByTestId("anno-tool-scalebar").click();
  await clickNearCorner();
  const popover = page.getByRole("dialog", { name: "New scale bar" });
  // One frame after the click, and a test types faster than that.
  await popover.locator("input:focus").waitFor();
  await page.keyboard.type("0");
  await page.keyboard.press("Enter");
  await popover.getByRole("alert").waitFor();
  await popover.getByLabel("Length").fill("40");
  await page.keyboard.press("Enter");
  await popover.waitFor({ state: "detached" });
  expect(
    await page.getByTestId("anno-tool-scalebar").getAttribute("aria-pressed"),
  ).toBe("false");
});
