/** Space and Undo with the real focus, key repeat and pointer capture. */

import { expect, it } from "vitest";
import { tempDir } from "../helpers/temp-dir";
import { testedApp } from "../helpers/tested-app";

const at = tempDir("keys");
const { start } = testedApp(() => at("user-data"));

it("Space presses a button reached with Tab, and moves the view after a click on one", async () => {
  const page = await start();
  page.setDefaultTimeout(5000);
  const rows = page.getByTestId("grid-rows-input");
  const gutter = page.getByTestId("outer-gutter-toggle");
  const panning = page.getByText(/^Panning/);

  await page.getByTestId("gutter-px-input").click();
  while (!(await gutter.evaluate((el) => el === document.activeElement))) {
    await page.keyboard.press("Tab");
  }
  expect(await gutter.isChecked()).toBe(true);
  await page.keyboard.press("Space");
  expect(await gutter.isChecked()).toBe(false);

  await gutter.click();
  // Any key makes Chromium show the focus ring.
  await page.keyboard.press("m");
  await page.keyboard.down("Space");
  await panning.waitFor();
  for (let i = 0; i < 5; i++) await page.keyboard.down("Space");
  await page.keyboard.up("Space");
  await panning.waitFor({ state: "detached" });
  expect(await gutter.isChecked()).toBe(true);

  // Undo in the middle of a drag takes back the drag and nothing else.
  await rows.fill("3");
  await rows.press("Enter");
  const edge = page.getByTestId("track-handle-col-0");
  const x = async () => Math.round((await edge.boundingBox())!.x);
  const before = await x();
  const box = (await edge.boundingBox())!;
  const middle = { x: box.x + box.width / 2, y: box.y + 40 };
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.down();
  await page.mouse.move(middle.x + 60, middle.y, { steps: 4 });
  await expect.poll(x).toBeGreaterThan(before + 40);
  await page.keyboard.press("Control+z");
  await expect.poll(x).toBe(before);
  await page.mouse.move(middle.x + 80, middle.y, { steps: 4 });
  await page.mouse.up();
  expect(await x()).toBe(before);
  expect(await rows.inputValue()).toBe("3");
  await page.getByTestId("undo-btn").click();
  await expect.poll(() => rows.inputValue()).toBe("2");
});
