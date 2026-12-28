/** Pictures that are moved in their panels, as far as they go. */

import { writeFile } from "node:fs/promises";
import sharp from "sharp";
import { expect, it } from "vitest";
import { initialFigureState } from "../../src/renderer/model/figure-state";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import { toMosaicFile } from "../../src/renderer/model/serialize";
import { CANVAS, image, label } from "../helpers/figures";
import { pixelsOf } from "../helpers/image-pixels";
import { tempDir } from "../helpers/temp-dir";
import { setFit, testedApp } from "../helpers/tested-app";

const at = tempDir("framing");
const { start, chooseFromMenu, answerDialogs } = testedApp(() =>
  at("user-data"),
);

it("keeps a picture in its panel, however it is scrolled and laid out", async () => {
  await sharp({
    create: { width: 1600, height: 400, channels: 3, background: "#c80000" },
  })
    .png()
    .toFile(at("wide.png"));
  const blank = initialFigureState();
  const state = {
    ...blank,
    outerGutter: false,
    pool: [
      {
        ...image("wide"),
        filePath: at("wide.png"),
        width: 1600,
        height: 400,
      },
    ],
    panels: blank.panels.map((panel, i) =>
      i === 0
        ? {
            ...panel,
            imageId: "wide",
            transform: {
              ...DEFAULT_TRANSFORM,
              fit: "cover" as const,
              crop: { x: 0, y: 0, w: 0.5, h: 1 },
            },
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
  const panel = page.locator("[data-panel-id][data-interactive=panel]").first();
  await panel.waitFor();

  /** The part of the panel's width, from its left edge, that is red. */
  async function redPart(name: string, columns: number): Promise<number> {
    await answerDialogs(at(name));
    await chooseFromMenu("File", "Export as PNG…");
    await page.getByText(new RegExp(`^Saved ${name}`)).waitFor();
    const { width, height, at: pixel } = await pixelsOf(at(name));
    const panelWidth = width / columns - width * 0.02;
    let red = 0;
    for (let i = 0; i < 100; i++) {
      const x = Math.floor(((i + 0.5) / 100) * panelWidth);
      const [r, g] = pixel(x, Math.floor(height * 0.25));
      if (r! > 150 && g! < 50) red++;
    }
    return red / 100;
  }

  // Cropped and in Fill, it stops at the edge of what the crop left.
  await panel.dblclick();
  await page.mouse.wheel(5000, 0);
  await page.keyboard.press("Escape");
  expect(await redPart("fill.png", 2)).toBe(1);

  const columns = page.getByTestId("grid-cols-input");
  await columns.fill("1");
  await columns.press("Enter");
  expect(await redPart("one.png", 1)).toBe(1);

  // In Fit, half of it stays in sight. It is 0.73 of the panel wide.
  await setFit(page, panel, "Fit");
  await panel.dblclick();
  await page.mouse.wheel(5000, 0);
  await page.keyboard.press("Escape");
  expect(await redPart("fit.png", 1)).toBeGreaterThan(0.35);
});

it("leaves the pictures in their panels when “1 label hidden” is dragged", async () => {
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
        ? {
            ...panel,
            imageId: names[i]!,
            transform: { ...DEFAULT_TRANSFORM, zoom: 4 },
          }
        : panel,
    ),
    annotations: [
      {
        ...label("t1", 20, 150),
        imageId: "red",
        panelId: blank.panels[0]!.id,
        anchor: { imgU: 0.05, imgV: 0.5 },
      },
    ],
  };
  const file = toMosaicFile({ state, canvas: CANVAS, appVersion: "0.1.0" });
  await writeFile(at("two.mosaic"), JSON.stringify(file));
  const page = await start();
  page.setDefaultTimeout(5000);
  await answerDialogs(at("two.mosaic"));
  await chooseFromMenu("File", "Open…");
  const badge = page.getByText("1 label hidden", { exact: true });
  const box = (await badge.boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  const other = (await page.getByTestId("panel-0-1").boundingBox())!;
  async function drag(from: number, to: number): Promise<void> {
    await page.mouse.move(from, y);
    await page.mouse.down();
    // Only a press that rests drags selected text.
    await page.waitForTimeout(400);
    await page.mouse.move(from + 15, y + 2, { steps: 4 });
    await page.mouse.move(to, y + 5, { steps: 8 });
    await page.mouse.up();
  }

  await page.mouse.dblclick(x, y);
  await page.getByTestId("frame-chrome").waitFor();
  // The first drag would select the words, and the second one take them along.
  await drag(x, x - 60);
  await drag(x - 20, other.x + other.width / 2);
  expect(await page.getByTestId("frame-chrome").count()).toBe(1);
  for (const name of [/^Panel A, .*: red\.png/, /^Panel B, .*: blue\.png/]) {
    expect(await page.getByLabel(name).count()).toBe(1);
  }
});
