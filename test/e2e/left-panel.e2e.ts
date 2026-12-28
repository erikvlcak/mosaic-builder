import { mkdir, rename } from "node:fs/promises";
import path from "node:path";
import type { Locator, Page } from "playwright-core";
import sharp from "sharp";
import { expect, it } from "vitest";
import { tempDir } from "../helpers/temp-dir";
import { testedApp } from "../helpers/tested-app";

const at = tempDir("left-panel");
const { start, answerDialogs } = testedApp(() => at("user-data"));

async function picture(...names: string[]): Promise<string> {
  const file = at(path.join(...names));
  await mkdir(path.dirname(file), { recursive: true });
  const create = { width: 40, height: 30, channels: 3, background: "#4060a0" };
  await sharp({ create: { ...create, channels: 3 } })
    .png()
    .toFile(file);
  return file;
}

const lines = (page: Page) => page.locator(".file-tree li").allTextContents();
const others = (page: Page) =>
  page.locator(".other-images .file-row-name").allTextContents();

async function openFolder(page: Page, folder: string): Promise<void> {
  await answerDialogs(folder);
  await page
    .getByRole("complementary", { name: "Images" })
    .getByRole("button", { name: "Open folder…" })
    .first()
    .click();
}

/** Drops files as the Finder does: Playwright itself can't. */
async function dropFromSystem(
  page: Page,
  target: Locator,
  files: string[],
  meanwhile?: () => Promise<void>,
): Promise<void> {
  const box = (await target.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  const send = (type: "dragEnter" | "dragOver" | "drop") =>
    cdp.send("Input.dispatchDragEvent", {
      type,
      x,
      y,
      data: { items: [], files, dragOperationsMask: 1 },
    });
  await send("dragEnter");
  await send("dragOver");
  await meanwhile?.();
  await send("dragOver");
  await send("drop");
}

// Windows lets nobody rename a folder that a program watches.
it.skipIf(process.platform === "win32")(
  "a folder that comes back shows what is in its subfolders again",
  async () => {
    await picture("run", "e1.png");
    await picture("run", "sub", "s1.png");
    const page = await start();
    await openFolder(page, at("run"));
    await page.getByRole("button", { name: "sub" }).click();
    const tree = ["run", "sub", "s1.png", "e1.png"];
    await expect.poll(() => lines(page)).toEqual(tree);

    await rename(at("run"), at("away"));
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect.poll(() => lines(page)).toHaveLength(2);
    await rename(at("away"), at("run"));
    await expect.poll(() => lines(page), { timeout: 5000 }).toEqual(tree);
    // It is watched again, too.
    await picture("run", "sub", "s2.png");
    await expect
      .poll(() => lines(page), { timeout: 5000 })
      .toEqual(["run", "sub", "s1.png", "s2.png", "e1.png"]);
  },
);

it("a file from another app goes into the panel below an open menu, or to Other images from a tab", async () => {
  const a = await picture("in", "a.png");
  const b = await picture("in", "b.png");
  const page = await start();
  const box = (await page.getByTestId("panel-0-1").boundingBox())!;
  await page.mouse.click(box.x + 20, box.y + 20, { button: "right" });
  await page.getByRole("menu").waitFor();
  await dropFromSystem(page, page.getByTestId("panel-1-0"), [a], () =>
    expect.poll(() => page.getByRole("menu").count()).toBe(0),
  );
  await expect
    .poll(() => page.getByTestId("panel-1-0").getAttribute("data-interactive"))
    .toBe("panel");

  await dropFromSystem(page, page.getByRole("tab").first(), [b]);
  await expect.poll(() => others(page)).toEqual(["a.png", "b.png"]);
});

it("presses on + in a menu are one undo step", async () => {
  const page = await start();
  await page.getByTestId("anno-tool-text").click();
  const layer = page.getByTestId("annotation-layer");
  await layer.click({ position: { x: 60, y: 60 } });
  await page
    .getByTestId("anno-text-input")
    .and(page.locator(":focus"))
    .waitFor();
  await page.keyboard.type("Control");
  await page.keyboard.press("Enter");
  await page
    .locator('[data-testid^="anno-hit-"]:not([data-testid*="letter"])')
    .click({ button: "right" });
  const size = page.getByRole("spinbutton", { name: "Size" });
  const before = Number(await size.inputValue());
  const more = page.getByRole("button", { name: "Increase size" });
  for (let i = 0; i < 3; i++) await more.click();
  await more.press("Enter");
  expect(await size.inputValue()).toBe(String(before + 4));
  await page.getByRole("button", { name: "Decrease size" }).click();
  await page.keyboard.press("Escape");
  // The −, all of the +, and the label itself.
  for (let i = 0; i < 3; i++) await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => page.getByTestId("undo-btn").isDisabled()).toBe(true);
});
