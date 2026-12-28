/** One place for each setting: from the windows and the panel into the file. */

import { writeFile } from "node:fs/promises";
import type { Locator, Page } from "playwright-core";
import { expect, it } from "vitest";
import { initialFigureState } from "../../src/renderer/model/figure-state";
import { toMosaicFile } from "../../src/renderer/model/serialize";
import { CANVAS, label } from "../helpers/figures";
import { pixelsOf } from "../helpers/image-pixels";
import { tempDir } from "../helpers/temp-dir";
import { message, testedApp } from "../helpers/tested-app";

const at = tempDir("settings");
const { start, running, quit, chooseFromMenu, answerDialogs } = testedApp(() =>
  at("user-data"),
);

const windowOf = (page: Page, name: string): Locator =>
  page.getByRole("dialog", { name, exact: true });
const section = (page: Page, name: string): Locator =>
  page.getByRole("group", { name, exact: true });

async function openProject(page: Page, name: string): Promise<void> {
  await answerDialogs(at(name));
  await chooseFromMenu("File", "Open…");
  await message(page, `Loaded ${name}`);
}

it("a letter's window stands beside it, by a right-click and by a double-click", async () => {
  const page = await start();
  page.setDefaultTimeout(5000);
  const letter = page.locator('[data-testid^="anno-hit-letter:"]').first();
  const { x, y, width, height } = (await letter.boundingBox())!;
  const window = windowOf(page, "Letter");
  for (const button of ["right", "left"] as const) {
    // At its left edge, where a window at the pointer would cover the letter.
    await page.mouse.click(x + 1, y + height / 2, {
      button,
      clickCount: button === "left" ? 2 : 1,
    });
    await window.waitFor();
    const beside = (await window.boundingBox())!;
    const gap = beside.x - (x + width);
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThan(20);
    expect(beside.y).toBeLessThan(y + height);
    await page.keyboard.press("Escape");
    await window.waitFor({ state: "detached" });
  }
});

const RED = [204, 0, 0];
const BLUE = [0, 51, 204];
const GREEN = [0, 170, 0];

it("the figure's style and a text's own one are in the exported file, and in the project after a restart", async () => {
  const blank = initialFigureState();
  const { text } = blank.globalStyle;
  const state = {
    ...blank,
    // So large that a stem is wider than its smooth edges.
    globalStyle: { ...blank.globalStyle, text: { ...text, sizePt: 40 } },
    annotations: [label("own", 40, 60), label("shared", 40, 180)],
  };
  const file = toMosaicFile({ state, canvas: CANVAS, appVersion: "0.1.0" });
  await writeFile(at("fig.mosaic"), JSON.stringify(file));

  /** Which of the three colors a part of the figure has, in figure px. */
  async function colorsAt(
    name: string,
    [left, top, right, bottom]: [number, number, number, number],
  ): Promise<number[][]> {
    const { width, at: pixel } = await pixelsOf(at(name));
    const scale = width / CANVAS.widthPx;
    const found = new Set<string>();
    for (let y = Math.ceil(top * scale); y < bottom * scale; y++) {
      for (let x = Math.ceil(left * scale); x < right * scale; x++) {
        found.add(pixel(x, y).slice(0, 3).join());
      }
    }
    return [RED, BLUE, GREEN].filter((color) => found.has(color.join()));
  }
  async function exportAs(page: Page, name: string): Promise<void> {
    await answerDialogs(at(name));
    await chooseFromMenu("File", "Export as PNG…");
    await message(page, `Saved ${name}`);
  }
  const OWN = [40, 60, 380, 140] as [number, number, number, number];
  const SHARED = [40, 180, 380, 260] as [number, number, number, number];

  let page = await start();
  page.setDefaultTimeout(5000);
  await openProject(page, "fig.mosaic");
  await page.getByTestId("anno-hit-own").click({ button: "right" });
  await windowOf(page, "Text").getByLabel("Color hex").fill("#CC0000");
  await page.getByRole("button", { name: "Settings for all text…" }).click();
  await section(page, "Text").getByLabel("Color hex").fill("#0033CC");
  await page.getByRole("button", { name: "Symbols", exact: true }).click();
  await section(page, "Symbols").getByLabel("Color hex").fill("#00AA00");

  await page.getByRole("button", { name: "Symbol ▾", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Choose a symbol" })
    .getByRole("button", { name: "Circle", exact: true })
    .click();
  const layer = page.getByTestId("annotation-layer");
  const figure = (await layer.boundingBox())!;
  const scale = figure.width / CANVAS.widthPx;
  await layer.click({ position: { x: 500 * scale, y: 420 * scale } });
  await page.getByRole("button", { name: "Symbol, Circle" }).waitFor();

  await exportAs(page, "before.png");
  expect(await colorsAt("before.png", OWN)).toEqual([RED]);
  expect(await colorsAt("before.png", SHARED)).toEqual([BLUE]);
  expect(await colorsAt("before.png", [498, 418, 502, 422])).toEqual([GREEN]);

  await answerDialogs(at("saved.mosaic"));
  await chooseFromMenu("File", "Save As…");
  await message(page, "Project saved");
  await quit();

  page = await start();
  page.setDefaultTimeout(5000);
  await openProject(page, "saved.mosaic");
  await page.getByText("1 text has its own style", { exact: true }).waitFor();
  const shared = section(page, "Text").getByLabel("Color hex");
  expect(await shared.inputValue()).toBe("#0033CC");
  await page.getByTestId("anno-hit-own").dblclick();
  const color = windowOf(page, "Text").getByLabel("Color hex");
  expect(await color.inputValue()).toBe("#CC0000");
  await page.getByRole("button", { name: "Reset color" }).click();
  expect(await color.inputValue()).toBe("#0033CC");
  await page.keyboard.press("Escape");
  await exportAs(page, "after.png");
  expect(await colorsAt("after.png", OWN)).toEqual([BLUE]);
});

it("messages stand beside Figure settings, and in the corner without it", async () => {
  const page = await start();
  page.setDefaultTimeout(5000);
  const toasts = page.locator(".toast");
  /** How far the messages are from the left edge, and from what is right of them. */
  async function roomBeside(rightEdge: number): Promise<[number, number]> {
    const boxes = await toasts.evaluateAll((all) =>
      all.map((toast) => {
        const { left, right } = toast.getBoundingClientRect();
        return { left, right };
      }),
    );
    return [
      Math.min(...boxes.map((box) => box.left)),
      rightEdge - Math.max(...boxes.map((box) => box.right)),
    ];
  }
  // An error stays until it is closed, and this name needs more than one line.
  const name = `${"long-name-".repeat(12)}.mosaic`;
  await writeFile(at(name), "no project");
  await answerDialogs(at(name));
  await chooseFromMenu("File", "Open…");
  await page.getByRole("alert").waitFor();

  await page.getByRole("button", { name: "Figure settings" }).click();
  const panel = page.locator(".figure-settings");
  const save = panel.getByRole("button", { name: "Use for new figures" });
  const windowWidth = () => page.evaluate(() => innerWidth);
  const widthAtStart = await windowWidth();
  for (const isNarrow of [false, true]) {
    if (isNarrow) {
      await running().evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0]!.setSize(640, 480);
      });
      await expect.poll(windowWidth).toBeLessThan(widthAtStart);
    }
    // The mouse stays on the button, where a message over it would be held.
    await save.click();
    await page.getByRole("status").filter({ hasText: "New figures" }).waitFor();
    const { x } = (await panel.boundingBox())!;
    // Each slides in from the right.
    await expect.poll(async () => (await roomBeside(x))[1]).toBe(16);
    expect((await roomBeside(x))[0]).toBeGreaterThanOrEqual(16);
    await save.click({ trial: true });
  }

  await page.getByRole("button", { name: "Close figure settings" }).click();
  await panel.waitFor({ state: "detached" });
  const edge = await windowWidth();
  await expect.poll(async () => (await roomBeside(edge))[1]).toBe(16);
});
