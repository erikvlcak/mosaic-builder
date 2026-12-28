/** Tab, Space and Undo with the real focus, key repeat and pointer capture. */

import { writeFile } from "node:fs/promises";
import type { Page } from "playwright-core";
import sharp from "sharp";
import { expect, it } from "vitest";
import { initialFigureState } from "../../src/renderer/model/figure-state";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import { toMosaicFile } from "../../src/renderer/model/serialize";
import { CANVAS, image, label } from "../helpers/figures";
import { tempDir } from "../helpers/temp-dir";
import { testedApp } from "../helpers/tested-app";

const at = tempDir("keys");
const { start, chooseFromMenu, answerDialogs } = testedApp(() =>
  at("user-data"),
);

it("Space presses a button reached with Tab, and moves the view after a click on one", async () => {
  const page = await start();
  page.setDefaultTimeout(5000);
  const rows = page.getByTestId("grid-rows-input");
  await page.getByRole("button", { name: "Figure settings" }).click();
  await page.getByRole("button", { name: "Gutter", exact: true }).click();
  const inGutter = page.getByRole("group", { name: "Gutter" });
  const gutter = inGutter.getByLabel("Outer gutter");
  const panning = page.getByText(/^Panning/);

  await inGutter.getByLabel("Width").click();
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

/** What a screen reader would say about the focused element. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    return el?.getAttribute("aria-label") ?? el?.textContent ?? "";
  });

async function tabTo(page: Page, name: RegExp): Promise<void> {
  for (let i = 0; i < 80; i++) {
    await page.keyboard.press("Tab");
    if (name.test(await focused(page))) return;
  }
  throw new Error(`Tab never got to ${String(name)}`);
}

it("a figure can be made with the keyboard alone", async () => {
  await sharp({
    create: { width: 800, height: 600, channels: 3, background: "#0a0" },
  })
    .png()
    .toFile(at("green.png"));
  const blank = initialFigureState();
  const state = {
    ...blank,
    annotations: [label("t1", 500, 400)],
    pool: [
      { ...image("green"), filePath: at("green.png"), width: 800, height: 600 },
    ],
    panels: blank.panels.map((panel, i) =>
      i === 0
        ? {
            ...panel,
            imageId: "green",
            transform: { ...DEFAULT_TRANSFORM, zoom: 2 },
          }
        : panel,
    ),
  };
  const file = toMosaicFile({ state, canvas: CANVAS, appVersion: "0.1.0" });
  await writeFile(at("fig.mosaic"), JSON.stringify(file));
  const page = await start();
  page.setDefaultTimeout(5000);
  await answerDialogs(at("fig.mosaic"));
  await chooseFromMenu("File", "Open…");
  await page.locator('[data-interactive="panel"]').first().waitFor();
  await chooseFromMenu("File", "New");
  await expect.poll(() => page.getByRole("tab").count()).toBe(2);

  // The strip: one stop, and the arrow keys change the tab.
  await tabTo(page, /^Untitled/);
  await page.keyboard.press("ArrowLeft");
  expect(await focused(page)).toBe("fig.mosaic");

  // Frame mode has the arrow keys, and gives them back.
  await tabTo(page, /^Panel A, row 1, column 1/);
  await expect.poll(() => focused(page)).toMatch(/green\.png$/);
  await page.keyboard.press("Enter");
  await page.getByTestId("frame-chrome").waitFor();
  await page.keyboard.press("ArrowRight");
  expect(await focused(page)).toMatch(/^Panel A/);
  await page.keyboard.press("Enter");
  await page.getByTestId("frame-chrome").waitFor({ state: "detached" });
  await page.keyboard.press("ArrowRight");
  expect(await focused(page)).toMatch(/^Panel B, row 1, column 2: empty/);

  // Two panels merged, with the focus on what became of them.
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("m");
  await expect
    .poll(() => page.getByRole("option").count(), { timeout: 5000 })
    .toBe(3);
  await expect.poll(() => focused(page)).toMatch(/^Panel B, row 1, column 2/);

  // A label moves, and Undo takes the way back as one.
  await tabTo(page, /^Text “hello”/);
  const hit = page.getByTestId("anno-hit-t1");
  const left = async () => (await hit.boundingBox())!.x;
  const before = await left();
  for (let i = 0; i < 3; i++) await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(left).toBeGreaterThan(before + 10);
  await page.keyboard.press("Control+z");
  await expect.poll(left).toBeCloseTo(before, 1);

  // Enter opens its window, and no line break gets into the words.
  await page.keyboard.press("Enter");
  await page.getByRole("dialog", { name: "Text" }).waitFor();
  await page.keyboard.type(" 2");
  await page.keyboard.press("Escape");
  await expect.poll(() => focused(page)).toBe("Text “hello 2”");
  await tabTo(page, /^Letter “A”/);
  await page.keyboard.press("Enter");
  await page.getByRole("dialog", { name: "Letter" }).waitFor();
  await page.keyboard.type("Q");
  await page.keyboard.press("Escape");
  await expect.poll(() => focused(page)).toBe("Letter “Q”");

  // The Export menu closes behind the focus.
  await page.getByTestId("export-menu-toggle").focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("dialog", { name: "Export" });
  await menu.waitFor();
  const { x, width } = (await menu.boundingBox())!;
  const inside = await page.evaluate(() => document.body.clientWidth);
  expect(x + width).toBeLessThanOrEqual(inside);
  // It must not give the window scrollbars either.
  const scrollbars = await page.evaluate(() => [
    document.documentElement.clientWidth - innerWidth,
    document.documentElement.clientHeight - innerHeight,
  ]);
  expect(scrollbars).toEqual([0, 0]);
  await page.keyboard.press("ArrowDown");
  expect(await focused(page)).toMatch(/^PNG/);
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "detached" });
  expect(await focused(page)).toMatch(/^Export/);
});
