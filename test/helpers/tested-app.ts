/** Drives the built app in a real window, for the tests in `test/e2e`. */

import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createRequire } from "node:module";
import path from "node:path";
import {
  _electron,
  type ElectronApplication,
  type Page,
  type Locator,
} from "playwright-core";
import { afterEach } from "vitest";

const ROOT = path.resolve(__dirname, "../..");
// Outside Electron, its package gives the path of the program.
const ELECTRON = createRequire(__filename)("electron") as unknown as string;

export interface TestedApp {
  start: () => Promise<Page>;
  running: () => ElectronApplication;
  quit: () => Promise<void>;
  chooseFromMenu: (menu: string, label: string) => Promise<void>;
  /** Starts the program once more, and gives its exit code. */
  startAgain: () => Promise<number | null>;
  /** The system's file dialogs can't be clicked: from now on they give this. */
  answerDialogs: (filePath: string) => Promise<void>;
  /** The same for its questions, which are noted from now on. */
  answerQuestions: (button: number) => Promise<void>;
  questions: () => Promise<string[]>;
}

/** `userData` is asked for at each start, once the folder of the test is there. */
export function testedApp(userData: () => string): TestedApp {
  let app: ElectronApplication | undefined;
  // Kept, because Playwright gives none for an app that has ended.
  let children: ChildProcess[] = [];
  // Each test has a folder of its own. Windows can hold the lock file of a
  // killed app for a moment, and the next one would take itself for a second
  // copy and quit.
  let test = 1;

  const running = (): ElectronApplication => {
    if (app === undefined) throw new Error("The app isn't running");
    return app;
  };

  // Where a test left one running, closing it could wait for ever for an answer
  // about unsaved changes.
  afterEach(async () => {
    await Promise.all(children.map(kill));
    children = [];
    app = undefined;
    test++;
  });

  const args = (): string[] => [`--user-data-dir=${userData()}-${test}`, ROOT];

  return {
    running,

    async start() {
      app = await _electron.launch({
        executablePath: ELECTRON,
        args: args(),
      });
      children.push(app.process());
      const page = await app.firstWindow();
      // One event of the real mouse, which can lie over the window, ends a drag
      // of the test. What Playwright sends doesn't come that way. macOS tells
      // where the mouse is all the same, right after a press, so the window goes
      // beside it there.
      await app.evaluate(({ BrowserWindow, screen }) => {
        const mouse = screen.getCursorScreenPoint();
        for (const window of BrowserWindow.getAllWindows()) {
          window.setIgnoreMouseEvents(true);
          if (process.platform !== "darwin") continue;
          const { x, y, width, height } = window.getBounds();
          const isOver =
            mouse.x >= x - 10 &&
            mouse.x <= x + width + 10 &&
            mouse.y >= y - 10 &&
            mouse.y <= y + height + 10;
          if (!isOver) continue;
          const isInLeftHalf = mouse.x < x + width / 2;
          const beside = isInLeftHalf ? mouse.x + 20 : mouse.x - width - 20;
          window.setPosition(beside, y);
        }
      });
      await page.getByRole("tab").first().waitFor();
      return page;
    },

    async quit() {
      await running().close();
      app = undefined;
    },

    async startAgain() {
      const child = spawn(ELECTRON, args(), { stdio: "ignore" });
      children.push(child);
      const [code] = (await once(child, "exit")) as [number | null];
      return code;
    },

    answerDialogs: (filePath) =>
      running().evaluate(({ dialog }, answer) => {
        dialog.showOpenDialog = () =>
          Promise.resolve({ canceled: false, filePaths: [answer] });
        dialog.showSaveDialog = () =>
          Promise.resolve({ canceled: false, filePath: answer });
      }, filePath),

    answerQuestions: (button) =>
      running().evaluate(({ dialog }, response) => {
        const asked: string[] = [];
        Object.assign(globalThis, { asked });
        dialog.showMessageBox = (...args: unknown[]) => {
          asked.push((args.at(-1) as { message: string }).message);
          return Promise.resolve({ response, checkboxChecked: false });
        };
      }, button),

    questions: () =>
      running().evaluate(
        () => (globalThis as unknown as { asked: string[] }).asked,
      ),

    chooseFromMenu: (menu, label) =>
      running().evaluate(
        ({ BrowserWindow, Menu }, wanted) => {
          const top = Menu.getApplicationMenu()?.items.find(
            (item) => item.label === wanted.menu,
          );
          const item = top?.submenu?.items.find(
            (i) => i.label === wanted.label,
          );
          if (item?.enabled !== true) {
            throw new Error(`${wanted.menu} offers no "${wanted.label}"`);
          }
          // Electron types it as any function.
          const click = item.click as (e: undefined, window?: object) => void;
          click(undefined, BrowserWindow.getAllWindows()[0]);
        },
        { menu, label },
      ),
  };
}

/** Waits for a message and closes it, because the next one can be the same. */
export async function message(
  page: Page,
  text: string | RegExp,
): Promise<void> {
  const shown = page.getByText(text, { exact: true });
  try {
    await shown.waitFor();
  } catch (cause) {
    // A run on another computer leaves nothing else to go by.
    const screen = await page.locator("body").innerText();
    throw new Error(`No "${String(text)}". On screen:\n${screen}`, { cause });
  }
  await page.getByRole("button", { name: "Dismiss notification" }).click();
  await shown.waitFor({ state: "detached" });
}

/** Sets how a picture fills its panel, in the panel's menu. */
export async function setFit(
  page: Page,
  panel: Locator,
  fit: "Fit" | "Fill" | "Stretch",
): Promise<void> {
  // Not its middle, where a label can lie.
  await panel.click({ button: "right", position: { x: 20, y: 60 } });
  await page.getByRole("menuitemradio", { name: fit, exact: true }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("menu").waitFor({ state: "detached" });
}

/** With its helper processes: on Windows they would hold the test's folder. */
async function kill(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  if (process.platform === "win32") {
    try {
      execFileSync("taskkill", ["/pid", String(child.pid), "/t", "/f"]);
    } catch {
      // A helper can end by itself in between. What counts is the exit below.
    }
  } else {
    child.kill("SIGKILL");
  }
  await exited;
}
