/** Drives the built app in a real window, for the tests in `test/e2e`. */

import { execFileSync, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createRequire } from "node:module";
import path from "node:path";
import {
  _electron,
  type ElectronApplication,
  type Page,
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
}

/** `userData` is asked for at each start, once the folder of the test is there. */
export function testedApp(userData: () => string): TestedApp {
  let app: ElectronApplication | undefined;
  // Kept, because Playwright gives none for an app that has ended.
  let child: ChildProcess | undefined;

  const running = (): ElectronApplication => {
    if (app === undefined) throw new Error("The app isn't running");
    return app;
  };

  // Where a test left it running, closing it could wait for ever for an answer
  // about unsaved changes.
  afterEach(async () => {
    if (child !== undefined) await kill(child);
    app = child = undefined;
  });

  return {
    running,

    async start() {
      app = await _electron.launch({
        executablePath: ELECTRON,
        args: [`--user-data-dir=${userData()}`, ROOT],
      });
      child = app.process();
      const page = await app.firstWindow();
      await page.getByRole("tab").first().waitFor();
      return page;
    },

    async quit() {
      await running().close();
      app = undefined;
    },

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
