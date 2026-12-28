/** The window itself: where it opens, what it tells the system, and what fits. */

import { expect, it } from "vitest";
import { tempDir } from "../helpers/temp-dir";
import { testedApp } from "../helpers/tested-app";

const at = tempDir("window");
const { start, running, quit, chooseFromMenu } = testedApp(() =>
  at("user-data"),
);

const setSize = (width: number, height: number): Promise<void> =>
  running().evaluate(
    ({ BrowserWindow }, size) => {
      BrowserWindow.getAllWindows()[0]!.setSize(size[0]!, size[1]!);
    },
    [width, height],
  );
const size = (): Promise<number[]> =>
  running().evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]!.getSize(),
  );

it("opens as large as it was, with the system's parts in the chosen theme", async () => {
  const themeOfSystem = () =>
    running().evaluate(({ nativeTheme }) => nativeTheme.themeSource);
  const page = await start();
  await page.getByRole("button", { name: "Dark" }).click();
  await expect.poll(themeOfSystem).toBe("dark");
  await setSize(820, 610);
  await expect.poll(size).toEqual([820, 610]);
  await quit();

  await start();
  expect(await size()).toEqual([820, 610]);
  await expect.poll(themeOfSystem).toBe("dark");
});

it("offers Undo in the menu only when there is something to undo", async () => {
  const page = await start();
  const offered = () =>
    running().evaluate(({ Menu }) =>
      Menu.getApplicationMenu()!
        .items.find((item) => item.label === "Edit")!
        .submenu!.items.filter((item) => /^(Undo|Redo)$/.test(item.label))
        .map((item) => item.enabled),
    );
  expect(await offered()).toEqual([false, false]);
  const rows = page.getByLabel("Rows");
  await rows.fill("3");
  await expect.poll(offered).toEqual([true, true]);
  await rows.press("Enter");
  await expect.poll(offered).toEqual([true, false]);
  await chooseFromMenu("Edit", "Undo");
  await expect.poll(offered).toEqual([false, true]);
});

it("keeps Figure settings and some of the figure in the smallest window", async () => {
  const page = await start();
  page.setDefaultTimeout(5000);
  await setSize(640, 480);
  await expect.poll(size).toEqual([640, 480]);
  const boxOf = async (selector: string) =>
    (await page.locator(selector).boundingBox())!;
  expect((await boxOf(".file-panel")).width).toBe(200);
  const whole = await boxOf('[data-testid="annotation-layer"]');

  // The lower right corner of the figure is its margin.
  await page.getByTestId("annotation-layer").click({
    button: "right",
    position: { x: whole.width - 2, y: whole.height - 2 },
  });
  await page.getByRole("menuitem", { name: "Gutter settings…" }).click();
  const [width, height] = await page.evaluate(() => [innerWidth, innerHeight]);
  const panel = await boxOf(".figure-settings");
  expect([panel.x + panel.width, panel.y + panel.height]).toEqual([
    width,
    height,
  ]);
  const title = page
    .locator(".figure-settings")
    .getByRole("button", { name: "Gutter", exact: true });
  const isInView = async (): Promise<boolean> => {
    const { y, height: tall } = (await title.boundingBox())!;
    return y >= panel.y && y + tall <= height;
  };
  await expect.poll(isInView).toBe(true);
  // Only the panel's own content scrolled.
  expect(await boxOf(".figure-settings")).toEqual(panel);

  // "Fit" shows the whole figure in what is left, and in all of it afterwards.
  const pane = await boxOf(".canvas-pane");
  expect(pane.width).toBeGreaterThan(100);
  await expect
    .poll(async () => {
      const { x, width: wide } = await boxOf(
        '[data-testid="annotation-layer"]',
      );
      return x >= pane.x && x + wide <= pane.x + pane.width;
    })
    .toBe(true);
  await page.getByRole("button", { name: "Close figure settings" }).click();
  await expect
    .poll(() => boxOf('[data-testid="annotation-layer"]'))
    .toEqual(whole);
});

it("a visit to a field of Figure settings is one undo step, and the panel is there again after a restart", async () => {
  let page = await start();
  page.setDefaultTimeout(5000);
  const settings = page.getByRole("button", { name: "Figure settings" });
  await settings.click();
  const size = page.getByRole("spinbutton", { name: "Size" });
  await size.click();
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press("ArrowUp");
    // Longer than the pause that ends a run of arrow keys on the figure.
    await page.waitForTimeout(500);
  }
  expect(await size.inputValue()).toBe("15");
  await page.keyboard.press("Tab");
  await chooseFromMenu("Edit", "Undo");
  await expect.poll(() => size.inputValue()).toBe("12");
  expect(await page.getByTestId("undo-btn").isDisabled()).toBe(true);

  await quit();
  page = await start();
  await page.getByRole("spinbutton", { name: "Size" }).waitFor();
});
