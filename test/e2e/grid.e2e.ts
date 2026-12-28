/** The grid's panels by mouse: their corners, their middle, and a dragged picture. */

import { writeFile } from "node:fs/promises";
import type { Page } from "playwright-core";
import sharp from "sharp";
import { expect, it } from "vitest";
import { initialFigureState } from "../../src/renderer/model/figure-state";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import { toMosaicFile } from "../../src/renderer/model/serialize";
import { CANVAS, image } from "../helpers/figures";
import { tempDir } from "../helpers/temp-dir";
import { testedApp } from "../helpers/tested-app";

const at = tempDir("grid");
const { start, running, chooseFromMenu, answerDialogs } = testedApp(() =>
  at("user-data"),
);

/** Counts the file dialogs from now on, and cancels them. */
async function countPickers(): Promise<() => Promise<number>> {
  await running().evaluate(({ dialog }) => {
    const shown = globalThis as { pickers?: number };
    shown.pickers = 0;
    dialog.showOpenDialog = () => {
      shown.pickers = (shown.pickers ?? 0) + 1;
      return Promise.resolve({ canceled: true, filePaths: [] });
    };
  });
  return () =>
    running().evaluate(() => (globalThis as { pickers?: number }).pickers ?? 0);
}

const middleOf = async (page: Page, id: string): Promise<[number, number]> => {
  const box = (await page.getByTestId(id).boundingBox())!;
  return [box.x + box.width / 2, box.y + box.height / 2];
};

it("a panel's corner comes back with the pointer from beyond its limit", async () => {
  const page = await start();
  page.setDefaultTimeout(5000);
  const width = async () =>
    (await page.getByTestId("panel-0-0").boundingBox())!.width;
  const before = await width();
  const box = (await page.getByTestId("panel-0-0").boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 10);
  const [x, y] = await middleOf(page, "corner-handle-br");
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + before * 1.4, y, { steps: 8 });
  await expect.poll(width).toBeGreaterThan(before * 1.5);
  await page.mouse.move(x, y, { steps: 8 });
  await expect.poll(width).toBeCloseTo(before, 1);
  await page.mouse.up();
  expect(await page.getByTestId("undo-btn").isEnabled()).toBe(false);
});

it("the middle of an empty panel moves the view, and opens one picker", async () => {
  const page = await start();
  page.setDefaultTimeout(5000);
  const pickers = await countPickers();
  const zoomIn = page.getByRole("button", { name: "Zoom in" });
  for (let i = 0; i < 3; i++) await zoomIn.click();
  // The zoom goes to the middle of the figure.
  await page.locator(".canvas-pane").evaluate((el) => el.scrollTo(0, 0));
  const [x, y] = await middleOf(page, "browse-zone-0-0");
  const zone = page.getByTestId("browse-zone-0-0");
  const look = () =>
    zone.evaluate(async (el) => {
      await Promise.all(el.getAnimations().map((a) => a.finished));
      const { backgroundColor, borderColor, boxShadow, cursor } =
        getComputedStyle(el);
      return { backgroundColor, borderColor, boxShadow, cursor };
    });
  const atRest = await look();
  await page.mouse.move(x, y);
  expect(await zone.evaluate((el) => el.matches(":hover"))).toBe(true);
  expect(await look()).toEqual({ ...atRest, cursor: "pointer" });
  await page.mouse.down();
  await page.mouse.move(x - 60, y - 40, { steps: 5 });
  await page.mouse.up();
  const [movedX, movedY] = await middleOf(page, "browse-zone-0-0");
  expect([movedX - x, movedY - y].map(Math.round)).toEqual([-60, -40]);
  expect(await pickers()).toBe(0);

  await page.mouse.dblclick(movedX, movedY);
  await expect.poll(pickers).toBe(1);

  // The second click of this one meets the panel that the first has restored.
  const box = (await page.getByTestId("panel-0-0").boundingBox())!;
  await page.mouse.click(box.x + box.width - 10, box.y + box.height - 10, {
    button: "right",
  });
  await page.getByRole("menuitem", { name: "Delete panel" }).click();
  await page.mouse.dblclick(...(await middleOf(page, "hole-0-0")));
  await page.getByTestId("panel-0-0").waitFor();
  await page.waitForTimeout(300);
  expect(await pickers()).toBe(1);
});

it("a dragged picture is shown elsewhere only while it can go there", async () => {
  const blank = initialFigureState();
  const names = ["red", "blue"];
  await Promise.all(
    names.map((background) =>
      sharp({ create: { width: 400, height: 300, channels: 3, background } })
        .png()
        .toFile(at(`${background}.png`)),
    ),
  );
  const state = {
    ...blank,
    pool: names.map((name) => ({
      ...image(name),
      filePath: at(`${name}.png`),
      width: 400,
      height: 300,
    })),
    panels: blank.panels.map((panel, i) =>
      i < 2
        ? { ...panel, imageId: names[i]!, transform: DEFAULT_TRANSFORM }
        : panel,
    ),
  };
  const file = toMosaicFile({ state, canvas: CANVAS, appVersion: "0.1.0" });
  await writeFile(at("fig.mosaic"), JSON.stringify(file));
  const page = await start();
  page.setDefaultTimeout(5000);
  await answerDialogs(at("fig.mosaic"));
  await chooseFromMenu("File", "Open…");
  await page.locator("[data-interactive=panel]").first().waitFor();

  const outline = (id: string) =>
    page.getByTestId(id).evaluate((el) => (el as HTMLElement).style.outline);
  const dimmed = page.locator(".grid-panel-dragged");
  const [x, y] = await middleOf(page, "panel-0-0");
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 20, y + 10, { steps: 4 });
  await expect.poll(() => dimmed.count()).toBe(1);

  await page.mouse.move(...(await middleOf(page, "panel-0-1")), { steps: 6 });
  await expect.poll(() => outline("panel-0-1")).toContain("--c-hover-stroke");
  expect(await dimmed.count()).toBe(0);

  await page.mouse.move(...(await middleOf(page, "merge-button")), {
    steps: 6,
  });
  await expect.poll(() => outline("panel-0-1")).not.toContain("hover-stroke");
  await expect.poll(() => dimmed.count()).toBe(1);
  await page.mouse.up();
  await expect.poll(() => dimmed.count()).toBe(0);
  expect(await page.getByTestId("undo-btn").isEnabled()).toBe(false);

  // Framing takes the press for itself, but the click is still the button's.
  const pickers = await countPickers();
  await page.mouse.dblclick(x, y);
  await page.getByTestId("frame-chrome").waitFor();
  await page.mouse.click(...(await middleOf(page, "browse-zone-1-1")));
  await expect.poll(pickers).toBe(1);
  expect(await page.getByTestId("frame-chrome").count()).toBe(0);
});
