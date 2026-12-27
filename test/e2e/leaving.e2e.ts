/**
 * The ways out of the app that go past its Close button. None of them may lose
 * unsaved figures without a word.
 */

import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import type { Page } from "playwright-core";
import { expect, it } from "vitest";
import { tempDir } from "../helpers/temp-dir";
import { testedApp } from "../helpers/tested-app";

const at = tempDir("leaving");
const { start, running, quit, chooseFromMenu } = testedApp(() =>
  at("user-data"),
);

const CANCEL = 2;

async function startWithUnsavedTab(): Promise<Page> {
  const page = await start();
  await changeFigure(page);
  return page;
}

async function changeFigure(page: Page): Promise<void> {
  const rows = page.getByRole("spinbutton", { name: "Rows" });
  await rows.fill("3");
  await rows.press("Enter");
  await page.locator(".tab-dirty").waitFor();
}

/** The system's questions can't be clicked, so each one gets this answer. */
async function answerQuestions(button: number): Promise<void> {
  await running().evaluate(({ dialog }, response) => {
    const asked: string[] = [];
    Object.assign(globalThis, { asked });
    dialog.showMessageBox = (...args: unknown[]) => {
      asked.push((args.at(-1) as { message: string }).message);
      return Promise.resolve({ response, checkboxChecked: false });
    };
  }, button);
}

const questions = (): Promise<string[]> =>
  running().evaluate(
    () => (globalThis as unknown as { asked: string[] }).asked,
  );

/**
 * Asks the app whether the session may end, as Windows does before it shuts
 * down: with the real message on Windows, with Electron's event elsewhere.
 */
async function maySessionEnd(): Promise<boolean> {
  if (process.platform !== "win32") {
    return running().evaluate(({ BrowserWindow }) => {
      let held = false;
      const event = {
        reasons: ["shutdown"],
        preventDefault: () => (held = true),
      };
      BrowserWindow.getAllWindows()[0]!.emit("query-session-end", event);
      return !held;
    });
  }
  const handle = await running().evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]!
      .getNativeWindowHandle()
      .readBigUInt64LE()
      .toString(),
  );
  const script = `
    $user32 = Add-Type -PassThru -Name User32 -Namespace Win -MemberDefinition '
      [DllImport("user32.dll")] public static extern IntPtr SendMessage(
        IntPtr window, uint message, IntPtr wParam, IntPtr lParam);'
    $user32::SendMessage([IntPtr]${handle}, 0x11, [IntPtr]::Zero, [IntPtr]::Zero)`;
  const { stdout } = await promisify(execFile)("powershell", [
    "-NoProfile",
    "-Command",
    script,
  ]);
  return stdout.trim() !== "0";
}

function isRunning(pid: number): boolean {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}

it("holds the end of the session and asks about unsaved figures", async () => {
  const page = await start();
  await answerQuestions(CANCEL);
  expect(await maySessionEnd()).toBe(true);
  await changeFigure(page);
  expect(await maySessionEnd()).toBe(false);
  await expect.poll(questions).toEqual(['"Untitled" has unsaved changes.']);
});

it("says that the page crashed, and starts it again", async () => {
  await startWithUnsavedTab();
  await answerQuestions(0);
  await running().evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]!.webContents.forcefullyCrashRenderer(),
  );
  await expect.poll(questions).toEqual(["The window stopped working."]);
  await expect
    .poll(
      () =>
        running().evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0]!.webContents.executeJavaScript(
            "document.querySelectorAll('[role=tab]').length",
          ),
        ),
      { timeout: 10_000 },
    )
    .toBe(1);
});

it("offers a way out when the page hangs", async () => {
  const page = await startWithUnsavedTab();
  let output = "";
  running().on("console", (message) => (output += message.text()));
  await answerQuestions(1);
  const { pid: appPid } = running().process();
  const pagePid = await running().evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]!.webContents.getOSProcessId(),
  );
  const closed = page.waitForEvent("close", { timeout: 15_000 });
  await page.evaluate(() => {
    setTimeout(() => {
      const start = Date.now();
      while (Date.now() - start < 30_000);
    });
  });
  await page.waitForTimeout(300);
  await running().evaluate(({ BrowserWindow }) => {
    // The app can end with its window, so the question is looked at before.
    const window = BrowserWindow.getAllWindows()[0]!;
    window.once("closed", () => {
      const { asked } = globalThis as unknown as { asked: string[] };
      console.log(`asked: ${asked.join()}`);
    });
    window.close();
  });
  await closed;
  expect(output).toContain("asked: The window doesn't answer.");
  await expect.poll(() => isRunning(pagePid), { timeout: 10_000 }).toBe(false);
  // On a Mac the app stays without a window.
  if (process.platform !== "darwin") {
    await expect
      .poll(() => isRunning(appPid!), { timeout: 10_000 })
      .toBe(false);
  }
});

it("stays on its own page", async () => {
  const page = await startWithUnsavedTab();
  for (const address of ["https://example.invalid/", "file:///"]) {
    await page.evaluate((to) => {
      window.location.href = to;
    }, address);
    await page.waitForTimeout(500);
    expect(await page.locator(".tab-dirty").count()).toBe(1);
  }
});

it("can't read the disk past its own interface", async () => {
  const page = await start();
  await writeFile(at("private.txt"), "private");
  const read = page.evaluate(
    async (url) => (await fetch(url)).text(),
    pathToFileURL(at("private.txt")).href,
  );
  await expect(read).rejects.toThrow(/Failed to fetch/);
  await quit();
});

it.runIf(process.platform === "darwin")(
  "opens a window from the menu when none is left",
  async () => {
    const page = await start();
    await running().evaluate(({ BrowserWindow, dialog }) => {
      dialog.showOpenDialog = () => {
        Object.assign(globalThis, { asked: ["open"] });
        return Promise.resolve({ canceled: true, filePaths: [] });
      };
      BrowserWindow.getAllWindows()[0]!.close();
    });
    await page.waitForEvent("close").catch(() => undefined);
    await expect(chooseFromMenu("File", "Save")).rejects.toThrow(/offers no/);

    const opened = running().waitForEvent("window");
    await chooseFromMenu("File", "Open…");
    await (await opened).getByRole("tab").first().waitFor();
    await expect.poll(questions).toEqual(["open"]);
  },
);
