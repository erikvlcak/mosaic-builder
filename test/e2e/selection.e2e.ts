/** What a click, a drag or a key acts on when several things lie together. */

import { readFile, writeFile } from "node:fs/promises";
import type { Page } from "playwright-core";
import sharp from "sharp";
import { expect, it } from "vitest";
import type {
  Annotation,
  SymbolAnnotation,
} from "../../src/renderer/model/annotations";
import { initialFigureState } from "../../src/renderer/model/figure-state";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import { toMosaicFile } from "../../src/renderer/model/serialize";
import { CANVAS, image, label } from "../helpers/figures";
import { tempDir } from "../helpers/temp-dir";
import { testedApp } from "../helpers/tested-app";

const at = tempDir("selection");
const { start, chooseFromMenu, answerDialogs } = testedApp(() =>
  at("user-data"),
);

const circle = (
  id: string,
  x: number,
  y: number,
  sizePx: number,
): SymbolAnnotation => ({
  id,
  kind: "symbol",
  z: 6,
  x,
  y,
  symbolId: "shape-circle",
  sizePx,
  rotationDeg: 0,
  style: { strokeWidthPx: 1, fillMode: "outlined" },
});

/** 2 × 2 panels, pictures in the upper two, and a wide gutter. */
async function open(annotations: Annotation[]): Promise<Page> {
  const blank = initialFigureState();
  const names = ["white", "green"];
  await Promise.all(
    names.map((background) =>
      sharp({ create: { width: 800, height: 600, channels: 3, background } })
        .png()
        .toFile(at(`${background}.png`)),
    ),
  );
  const state = {
    ...blank,
    gutterPx: 40,
    annotations,
    pool: names.map((name) => ({
      ...image(name),
      filePath: at(`${name}.png`),
      width: 800,
      height: 600,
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
  await panels(page).first().waitFor();
  return page;
}

const panels = (page: Page) =>
  page.locator("[data-panel-id][data-interactive=panel]");

/** From a point of the figure to one of the window. */
async function toWindow(page: Page): Promise<{
  p: (x: number, y: number) => [number, number];
  scale: number;
}> {
  const box = (await page.getByTestId("annotation-layer").boundingBox())!;
  const scale = box.width / CANVAS.widthPx;
  return { p: (x, y) => [box.x + x * scale, box.y + y * scale], scale };
}

async function drag(
  page: Page,
  from: [number, number],
  to: [number, number],
): Promise<void> {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 5 });
  await page.mouse.up();
}

const hitOf = (page: Page, id: string) => page.getByTestId(`anno-hit-${id}`);
const outlineOf = (page: Page, id: string) =>
  page.getByTestId(`anno-selection-chrome-${id}`);
const isShown = (page: Page, id: string) => hitOf(page, id).isVisible();
/** It takes the focus a moment after it opens. */
const textField = (page: Page) =>
  page.locator("[data-testid=anno-text-input]:focus");
const canUndo = (page: Page) => page.getByTestId("undo-btn").isEnabled();

it("a click on the gray area or a gutter ends every selection", async () => {
  const page = await open([label("t", 100, 100)]);
  const { p } = await toWindow(page);
  const [grayX, grayY] = p(-10, 300);
  await hitOf(page, "t").click();
  await outlineOf(page, "t").waitFor();
  await page.mouse.click(grayX, grayY);
  expect(await outlineOf(page, "t").count()).toBe(0);
  await page.keyboard.press("Delete");
  expect(await isShown(page, "t")).toBe(true);

  const handles = page.getByTestId("selected-panel-handles");
  // The outer gutter, and the one between two rows.
  for (const gutter of [p(20, 200), p(200, 300)]) {
    await panels(page).first().click();
    await handles.waitFor();
    await page.mouse.click(...gutter);
    expect(await handles.count()).toBe(0);
  }
  expect(await canUndo(page)).toBe(false);

  // Moving the view is no click.
  await panels(page).first().click();
  await drag(page, [grayX, grayY], [grayX, grayY + 30]);
  expect(await handles.count()).toBe(1);
});

it("a press over the gap between two rows is for the label on it", async () => {
  const page = await open([
    label("on-gap", 100, 294),
    label("below", 100, 325),
    circle("ring", 600, 352, 30),
  ]);
  const { p, scale } = await toWindow(page);

  // A click beside its middle doesn't move the divider.
  await page.mouse.click(...p(300, 304));
  expect(await canUndo(page)).toBe(false);
  await drag(page, p(300, 304), p(300, 324));
  await expect.poll(() => canUndo(page)).toBe(true);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => canUndo(page)).toBe(false);

  const before = (await hitOf(page, "on-gap").boundingBox())!;
  await drag(page, p(105, 301), p(145, 301));
  await expect
    .poll(async () => {
      const after = (await hitOf(page, "on-gap").boundingBox())!;
      return (after.x - before.x) / scale;
    })
    .toBeCloseTo(40, -1);

  await hitOf(page, "below").click();
  await page.getByTestId("anno-delete-chip").click();
  expect(await isShown(page, "below")).toBe(false);

  await hitOf(page, "ring").click();
  const grip = page.getByTestId("anno-symbol-handle-rotate");
  const { x, y } = (await grip.boundingBox())!;
  await drag(page, [x + 4, y + 4], [x + 60, y + 40]);
  await chooseFromMenu("File", "Save");
  await page.getByText("Project saved", { exact: true }).waitFor();
  const saved = JSON.parse(await readFile(at("fig.mosaic"), "utf8")) as {
    state: { annotations: Annotation[] };
  };
  const ring = saved.state.annotations.find((a) => a.id === "ring");
  expect((ring as SymbolAnnotation).rotationDeg).toBeGreaterThan(20);

  // A tool places on the gutter too.
  await page.getByTestId("anno-tool-text").click();
  await page.mouse.click(...p(300, 300));
  await textField(page).waitFor();
});

it("a click moves nothing, and a small symbol can be moved twice", async () => {
  const page = await open([
    label("t", 100, 100),
    label("near", 103, 160),
    circle("dot", 600, 150, 8),
  ]);
  const { p, scale } = await toWindow(page);
  await drag(page, p(110, 167), [p(110, 167)[0] + 1, p(110, 167)[1]]);
  expect(await outlineOf(page, "near").count()).toBe(1);
  expect(await canUndo(page)).toBe(false);

  // Shift held from the start drags a selected label without snapping.
  await page.keyboard.down("Shift");
  await drag(page, p(110, 167), p(150, 200));
  await page.keyboard.up("Shift");
  expect(await outlineOf(page, "near").count()).toBe(1);
  expect(await canUndo(page)).toBe(true);
  await page.keyboard.down("Shift");
  await hitOf(page, "near").click();
  await page.keyboard.up("Shift");
  expect(await outlineOf(page, "near").count()).toBe(0);

  const box = async () => (await hitOf(page, "dot").boundingBox())!;
  const before = await box();
  const moved = async () => ((await box()).x - before.x) / scale;
  await drag(page, p(600, 150), p(630, 150));
  await expect.poll(moved).toBeCloseTo(30, 0);
  await drag(page, p(630, 150), p(660, 150));
  await expect.poll(moved).toBeCloseTo(60, 0);
  expect((await box()).width).toBeCloseTo(before.width, 0);
});

it("the first click beside a framed picture selects, and tools place on it", async () => {
  const page = await open([label("t", 500, 100), circle("ring", 600, 200, 40)]);
  const { p } = await toWindow(page);
  const framing = page.getByText("Framing", { exact: false }).first();
  await panels(page).first().dblclick();
  await framing.waitFor();
  await page.mouse.click(...p(510, 107));
  await outlineOf(page, "t").waitFor();
  expect(await page.getByTestId("frame-chrome").count()).toBe(0);
  await page.keyboard.press("Delete");
  expect(await isShown(page, "t")).toBe(false);
  expect(await panels(page).count()).toBe(2);

  // An empty panel, beside its middle and away from its letter.
  await panels(page).first().dblclick();
  await framing.waitFor();
  await page.mouse.click(...p(60, 540));
  await expect
    .poll(() => page.getByRole("option", { selected: true }).count())
    .toBe(1);
  expect(
    await page
      .getByRole("option", { selected: true })
      .getAttribute("aria-label"),
  ).toMatch(/^Panel C, .*empty/);

  await panels(page).first().dblclick();
  await framing.waitFor();
  await page.getByTestId("anno-tool-text").click();
  await page.mouse.click(...p(200, 150));
  await textField(page).waitFor();
  await page.keyboard.type("A");
  await page.keyboard.press("Enter");
  expect(await page.getByTestId("frame-chrome").count()).toBe(1);
});

it("a double-click on a label opens its window and leaves the picture alone", async () => {
  const page = await open([label("t", 100, 100), circle("ring", 200, 200, 60)]);
  const framing = page.getByTestId("frame-chrome");
  const window = (name: string) => page.getByRole("dialog", { name });
  const words = (name: string) =>
    window(name).getByLabel("Text", { exact: true });

  await hitOf(page, "t").dblclick();
  await window("Text").waitFor();
  await page.keyboard.type("!");
  expect(await words("Text").inputValue()).toBe("hello!");
  await page.keyboard.press("Enter");
  await window("Text").waitFor({ state: "detached" });

  await page.locator('[data-testid^="anno-hit-letter:"]').first().dblclick();
  await window("Letter").waitFor();
  await page.keyboard.type("Q");
  expect(await words("Letter").inputValue()).toBe("Q");
  await page.keyboard.press("Escape");

  await hitOf(page, "ring").dblclick();
  await window("Symbol").waitFor();
  const focused = page.locator(":focus");
  expect(await focused.getAttribute("title")).toBe("Circle");
  await page.keyboard.press("Escape");
  await window("Symbol").waitFor({ state: "detached" });
  // Its corner is a handle once it is selected.
  const { x, y, width, height } = (await hitOf(page, "ring").boundingBox())!;
  await page.mouse.dblclick(x + width, y + height);
  await window("Symbol").waitFor();
  await page.keyboard.press("Escape");
  expect(await framing.count()).toBe(0);

  // In Frame mode everything is for the picture.
  const { p } = await toWindow(page);
  await page.mouse.dblclick(...p(60, 250));
  await framing.waitFor();
  await hitOf(page, "t").dblclick();
  expect(await page.getByRole("dialog").count()).toBe(0);
  expect(await framing.count()).toBe(1);
});

it("the selection follows a dragged picture and ends with what is gone", async () => {
  const page = await open([label("t", 100, 100)]);
  await panels(page).first().click();
  await panels(page).first().dragTo(panels(page).nth(1));
  await page.keyboard.press("Delete");
  // The green one is left, in the first panel.
  expect(await panels(page).count()).toBe(1);
  const left = (await panels(page).first().boundingBox())!;
  const { p } = await toWindow(page);
  expect(left.x).toBeLessThan(p(100, 0)[0]);

  await page.getByTestId("anno-tool-text").click();
  await page.mouse.click(...p(200, 200));
  await textField(page).waitFor();
  await page.keyboard.type("B");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+z");
  await panels(page).first().click();
  await page.keyboard.press("Delete");
  expect(await panels(page).count()).toBe(0);
});

it("one click closes the symbol gallery and places the pressed shape", async () => {
  const page = await open([]);
  const { p } = await toWindow(page);
  const symbols = page.locator(
    '[data-testid^="anno-hit-"]:not([data-testid*="letter"])',
  );
  const tool = page.getByRole("button", { name: "Symbol ▾", exact: true });
  const gallery = page.getByRole("dialog", { name: "Choose a symbol" });
  await tool.click();
  await gallery.waitFor();
  await page.mouse.click(...p(100, 500));
  await gallery.waitFor({ state: "detached" });
  expect(await symbols.count()).toBe(1);
  expect(await tool.getAttribute("aria-pressed")).toBe("false");

  // Enter opens it, and its keyup is over the shape that has the focus now.
  await page.getByTestId("anno-tool-text").focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await gallery.locator("[aria-pressed=true]:focus").waitFor();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await gallery.waitFor({ state: "detached" });
  expect(await tool.getAttribute("aria-pressed")).toBe("true");
  await page.mouse.click(...p(300, 500));
  await expect.poll(() => symbols.count()).toBe(2);
});

it("a tool ignores what is selected", async () => {
  const page = await open([label("t", 100, 100)]);
  await hitOf(page, "t").click();
  await page.getByTestId("anno-tool-text").click();
  // The × deletes the label and places nothing.
  await page.getByTestId("anno-delete-chip").click();
  expect(await isShown(page, "t")).toBe(false);
  expect(await page.getByTestId("anno-text-input").count()).toBe(0);
  await page.keyboard.press("Escape");

  // A corner handle of the selected panel is no obstacle.
  const handle = page.getByTestId("corner-handle-bl");
  await panels(page).first().click();
  const { x, y } = (await handle.boundingBox())!;
  await page.getByTestId("anno-tool-text").click();
  await page.mouse.click(x + 8, y + 4);
  await textField(page).waitFor();
  await page.keyboard.press("Escape");

  // Its menu, not the one of the picture below the ×.
  await page.keyboard.press("ControlOrMeta+z");
  await hitOf(page, "t").click();
  await page.getByTestId("anno-delete-chip").click({ button: "right" });
  expect(await outlineOf(page, "t").count()).toBe(1);
  await page.keyboard.press("Escape");
  await panels(page).first().click();
  await handle.click({ button: "right", position: { x: 2, y: 10 } });
  expect(await handle.count()).toBe(1);
});
