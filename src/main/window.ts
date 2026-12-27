/**
 * Pure factory that resolves a BrowserWindow config from inputs.
 * Kept side-effect-free so it can be unit-tested without Electron.
 */

import type { WindowBounds } from "./window-place";

export interface WindowFactoryInput {
  preloadPath: string;
  devServerUrl: string | undefined;
  /** Where the window was last. */
  place?: WindowBounds | undefined;
}

export type LoadTarget = { kind: "url"; url: string } | { kind: "file" };

export interface ResolvedWindowConfig extends WindowBounds {
  minWidth: number;
  minHeight: number;
  show: boolean;
  backgroundColor: string;
  webPreferences: {
    preload: string;
    contextIsolation: true;
    nodeIntegration: false;
    sandbox: true;
    webSecurity: true;
  };
  loadTarget: LoadTarget;
}

export function resolveWindowConfig(
  input: WindowFactoryInput,
): ResolvedWindowConfig {
  return {
    width: 1440,
    height: 900,
    ...input.place,
    // Beside the two panels, the figure keeps some room.
    minWidth: 640,
    minHeight: 480,
    show: false,
    backgroundColor: "#FFFFFF",
    webPreferences: {
      preload: input.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
    loadTarget:
      input.devServerUrl !== undefined
        ? { kind: "url", url: input.devServerUrl }
        : { kind: "file" },
  };
}
