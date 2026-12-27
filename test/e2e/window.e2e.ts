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

it("keeps the style settings and some of the figure in the smallest window", async () => {
  const page = await start();
  await setSize(640, 480);
  await expect.poll(size).toEqual([640, 480]);
  const boxOf = async (selector: string) =>
    (await page.locator(selector).boundingBox())!;
  expect((await boxOf(".file-panel")).width).toBe(200);
  expect((await boxOf(".canvas-pane")).width).toBeGreaterThan(100);

  await page.getByTestId("style-scalebar-btn").click();
  const popover = await boxOf(".popover");
  const [width, height] = await page.evaluate(() => [innerWidth, innerHeight]);
  expect(popover.x).toBeGreaterThanOrEqual(0);
  expect(popover.x + popover.width).toBeLessThanOrEqual(width);
  expect(popover.y + popover.height).toBeLessThanOrEqual(height);
});
