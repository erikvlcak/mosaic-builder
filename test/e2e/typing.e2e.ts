/** Fields whose text is still being typed, with the real focus and wheel. */

import type { Locator } from "playwright-core";
import { expect, it } from "vitest";
import { tempDir } from "../helpers/temp-dir";
import { testedApp } from "../helpers/tested-app";

const at = tempDir("typing");
const { start, chooseFromMenu } = testedApp(() => at("user-data"));

it("finishes a label by a click, and leaves the click and Undo to what they are for", async () => {
  const page = await start();
  page.setDefaultTimeout(5000);

  const layer = page.getByTestId("annotation-layer");
  const field = page.getByTestId("anno-text-input");
  const labels = page.locator(
    '[data-testid^="anno-hit-"]:not([data-testid*="letter"])',
  );
  const placeOf = async (what: Locator) => (await what.boundingBox())!;
  const rows = page.getByTestId("grid-rows-input");

  // A step that Undo must not touch while something is being typed.
  await rows.fill("3");
  await rows.press("Enter");

  await page.getByTestId("anno-tool-text").click();
  await layer.click({ position: { x: 60, y: 60 } });
  await field.and(page.locator(":focus")).waitFor();
  await page.keyboard.type("Contrl");
  const before = await placeOf(field);
  await chooseFromMenu("Edit", "Undo");
  await expect.poll(() => field.inputValue()).not.toBe("Contrl");
  expect(await rows.inputValue()).toBe("3");
  await field.fill("Control");

  // A click into another field ends the label where it stands, and gets there.
  await page.getByTestId("grid-cols-input").click();
  await field.waitFor({ state: "detached" });
  expect(
    await page.evaluate(() =>
      document.activeElement?.getAttribute("data-testid"),
    ),
  ).toBe("grid-cols-input");
  await expect.poll(() => labels.count()).toBe(1);
  const placed = await placeOf(labels.first());
  expect(Math.abs(placed.x - before.x)).toBeLessThan(6);
  expect(Math.abs(placed.y - before.y)).toBeLessThan(6);

  // A click with the Text tool's label open selects what it hits.
  await page.getByTestId("anno-tool-text").click();
  await layer.click({ position: { x: 200, y: 60 } });
  await field.and(page.locator(":focus")).waitFor();
  await page.keyboard.type("Drug A");
  await labels.first().click();
  await expect.poll(() => labels.count()).toBe(2);
  const isSelected = (name: string) =>
    page
      .getByRole("button", { name: `Text “${name}”`, exact: true })
      .getAttribute("aria-pressed");
  await expect.poll(() => isSelected("Control")).toBe("true");
  expect(await isSelected("Drug A")).toBe("false");

  // The wheel over a number that has the caret changes nothing.
  await rows.click();
  await page.mouse.wheel(0, 100);
  await page.mouse.wheel(0, 100);
  expect(await rows.inputValue()).toBe("3");
});

it("takes a label of several lines, and grows with it", async () => {
  const page = await start();
  page.setDefaultTimeout(5000);
  const field = page.getByTestId("anno-text-input");

  await page.getByTestId("anno-tool-text").click();
  await page
    .getByTestId("annotation-layer")
    .click({ position: { x: 60, y: 60 } });
  await field.and(page.locator(":focus")).waitFor();
  await page.keyboard.type("Control");
  const heightOf = async () => (await field.boundingBox())!.height;
  const oneLine = await heightOf();
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("  day 3");
  expect(await heightOf()).toBeGreaterThan(oneLine * 1.5);
  await page.keyboard.press("Enter");
  await field.waitFor({ state: "detached" });

  await page.getByTestId(/^anno-hit-(?!letter)/).dblclick();
  const words = page
    .getByRole("dialog", { name: "Text" })
    .getByLabel("Text", { exact: true });
  expect(await words.inputValue()).toBe("Control\n  day 3");
});
