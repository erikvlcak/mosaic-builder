/** Moving and zooming the view, which only a real layout can show. */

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

const at = tempDir("view");
const { start, running, chooseFromMenu, answerDialogs } = testedApp(() =>
  at("user-data"),
);

/** A figure whose first two panels show a picture, in a window of this size. */
async function open(width: number, height: number): Promise<Page> {
  await sharp({
    create: { width: 1000, height: 1000, channels: 3, background: "#c80000" },
  })
    .png()
    .toFile(at("red.png"));
  const blank = initialFigureState();
  const ids = ["one", "two"];
  const state = {
    ...blank,
    pool: ids.map((id) => ({
      ...image(id),
      filePath: at("red.png"),
      width: 1000,
      height: 1000,
    })),
    panels: blank.panels.map((panel, i) =>
      ids[i] === undefined
        ? panel
        : {
            ...panel,
            imageId: ids[i],
            transform: { ...DEFAULT_TRANSFORM, fit: "cover" as const },
          },
    ),
  };
  const file = toMosaicFile({ state, canvas: CANVAS, appVersion: "0.1.0" });
  await writeFile(at("fig.mosaic"), JSON.stringify(file));

  const page = await start();
  page.setDefaultTimeout(5000);
  await running().evaluate(
    ({ BrowserWindow }, size) => {
      BrowserWindow.getAllWindows()[0]!.setContentSize(size[0]!, size[1]!);
    },
    [width, height],
  );
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width);
  await answerDialogs(at("fig.mosaic"));
  await chooseFromMenu("File", "Open…");
  await page.locator('[data-interactive="panel"]').first().waitFor();
  return page;
}

const CONTROL = process.platform === "darwin" ? "Meta" : "Control";

/** The spot of the figure, as shares of it, at a place on the screen. */
async function spotAt(
  page: Page,
  [x, y]: readonly [number, number],
): Promise<{ u: number; v: number }> {
  const box = (await page.getByTestId("editor-canvas").boundingBox())!;
  return { u: (x - box.x) / box.width, v: (y - box.y) / box.height };
}

it("zooms about the pointer, and from the menu about the middle", async () => {
  const page = await open(1200, 800);
  const pane = page.locator(".canvas-pane");
  const box = (await pane.boundingBox())!;
  const widthNow = async () =>
    (await page.getByTestId("editor-canvas").boundingBox())!.width;

  const pointer = [box.x + box.width * 0.7, box.y + box.height * 0.6] as const;
  const spot = await spotAt(page, pointer);
  const width = await widthNow();
  await page.mouse.move(...pointer);
  await page.keyboard.down(CONTROL);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -120);
  await page.keyboard.up(CONTROL);
  await expect.poll(widthNow).toBeGreaterThan(width * 2.5);
  const now = await spotAt(page, pointer);
  expect(now.u).toBeCloseTo(spot.u, 2);
  expect(now.v).toBeCloseTo(spot.v, 2);

  await chooseFromMenu("View", "Zoom to Fit");
  await expect.poll(widthNow).toBeCloseTo(width, 0);
  for (let i = 0; i < 5; i++) await chooseFromMenu("View", "Zoom In");
  await expect.poll(widthNow).toBeGreaterThan(width * 2.5);
  const { clientWidth, clientHeight } = await pane.evaluate((el) => ({
    clientWidth: el.clientWidth,
    clientHeight: el.clientHeight,
  }));
  const middle = await spotAt(page, [
    box.x + clientWidth / 2,
    box.y + clientHeight / 2,
  ]);
  expect(middle.u).toBeCloseTo(0.5, 2);
  expect(middle.v).toBeCloseTo(0.5, 2);
});

it("a drag of the view or of the framed picture clicks nothing", async () => {
  const page = await open(1200, 800);
  const mode = (id: string) =>
    page.getByTestId(id).getAttribute("data-mode", { timeout: 1000 });
  const middleOf = async (id: string): Promise<[number, number]> => {
    const { x, y, width, height } = (await page.getByTestId(id).boundingBox())!;
    return [x + width / 2, y + height / 2];
  };
  const drag = async (from: [number, number], dx: number, dy: number) => {
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(from[0] + dx / 2, from[1] + dy / 2);
    await page.mouse.move(from[0] + dx, from[1] + dy);
    await page.mouse.up();
  };
  for (let i = 0; i < 3; i++) await chooseFromMenu("View", "Zoom In");
  await page.getByTestId("panel-0-0").dblclick();
  expect(await mode("panel-0-0")).toBe("editing");

  // Within the neighbour, both with the hand tool and as a framing drag.
  const neighbour = await middleOf("panel-0-1");
  await page.keyboard.down("Space");
  await drag([neighbour[0] - 40, neighbour[1]], 30, 20);
  await page.keyboard.up("Space");
  expect(await mode("panel-0-0")).toBe("editing");
  await drag([neighbour[0] - 40, neighbour[1]], 40, 10);
  expect(await mode("panel-0-0")).toBe("editing");

  // An empty panel, whose click would select it.
  await page.keyboard.press("Escape");
  const empty = (await page.getByTestId("panel-1-0").boundingBox())!;
  await drag([empty.x + 40, empty.y + 20], 30, -30);
  expect(await mode("panel-0-0")).toBe("selected");
  expect(await mode("panel-1-0")).toBeNull();
  await page.mouse.click(empty.x + 80, empty.y - 5);
  await expect.poll(() => mode("panel-1-0")).toBe("selected");
});

it("shows all of the crop window in a small app window", async () => {
  const page = await open(700, 560);
  await page.getByTestId("panel-0-0").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Crop…" }).click();
  const [width, height] = await page.evaluate(() => [innerWidth, innerHeight]);
  for (const id of [
    "crop-modal",
    "crop-canvas-wrapper",
    "crop-preview",
    "crop-apply",
  ]) {
    const box = (await page.getByTestId(id).boundingBox())!;
    expect(box.x, id).toBeGreaterThanOrEqual(0);
    expect(box.y, id).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, id).toBeLessThanOrEqual(width);
    expect(box.y + box.height, id).toBeLessThanOrEqual(height);
  }
  const modal = page.getByTestId("crop-modal");
  expect(await modal.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(
    0,
  );

  // The crop follows the pointer, though the picture is shown smaller.
  const picture = (await page
    .getByTestId("crop-canvas-wrapper")
    .boundingBox())!;
  const handle = (await page.getByTestId("crop-handle-e").boundingBox())!;
  const y = handle.y + handle.height / 2;
  await page.mouse.move(handle.x + handle.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(picture.x + picture.width / 2, y, { steps: 3 });
  await page.mouse.up();
  await expect
    .poll(async () => {
      const text = await page.getByText(/^w: /).innerText();
      return parseFloat(text.slice("w: ".length));
    })
    .toBeCloseTo(50, 0);
});
