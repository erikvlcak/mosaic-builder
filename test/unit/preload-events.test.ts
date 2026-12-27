import { describe, it, expect, vi, beforeEach } from "vitest";
import type { MosaicApi } from "../../src/preload/api";

const listeners = new Map<string, (...args: unknown[]) => void>();
const send = vi.fn<(...args: unknown[]) => void>();
const invoke = vi.fn<(...args: unknown[]) => Promise<unknown>>();
let exposed: MosaicApi | undefined;

vi.mock("electron", () => ({
  contextBridge: {
    exposeInMainWorld: (_key: string, api: MosaicApi) => {
      exposed = api;
    },
  },
  ipcRenderer: {
    on: (ch: string, fn: (...args: unknown[]) => void) => listeners.set(ch, fn),
    off: (ch: string) => listeners.delete(ch),
    send: (...args: unknown[]) => send(...args),
    invoke: (...args: unknown[]) => invoke(...args),
  },
  webUtils: { getPathForFile: (file: File) => `/dropped/${file.name}` },
}));

beforeEach(async () => {
  listeners.clear();
  send.mockClear();
  invoke.mockClear();
  vi.resetModules();
  await import("../../src/preload/preload");
});

const TAB = {
  id: "tab-2",
  title: "Untitled 2",
  dirty: true,
  canUndo: true,
  canRedo: false,
};

describe("preload bridge", () => {
  it("tells main which theme was chosen", () => {
    exposed!.setTheme("dark");
    expect(send).toHaveBeenCalledWith("mosaic:set-theme", "dark");
  });

  it("delivers the before-close event by name, though main sends no payload (B14)", () => {
    const handler = vi.fn();
    exposed!.onAppEvent(handler);
    // ipcRenderer passes (event, ...payload); main sends none.
    listeners.get("app:before-close")!({});
    expect(handler).toHaveBeenCalledWith("app:before-close");
  });

  it("forwards Window ▸ <tab> as the tab id and sends the tab list to main (B16)", () => {
    const onSelect = vi.fn();
    exposed!.onSelectTab(onSelect);
    listeners.get("menu:select-tab")!({}, "tab-2");
    expect(onSelect).toHaveBeenCalledWith("tab-2");
    exposed!.syncTabs([TAB], "tab-2");
    expect(send).toHaveBeenCalledWith("mosaic:sync-tabs", [TAB], "tab-2");
  });

  it("passes an export's progress on until unsubscribed", () => {
    const handler = vi.fn();
    const unsubscribe = exposed!.onExportProgress(handler);
    listeners.get("export:progress")!({}, { exportId: "1", share: 0.4 });
    expect(handler).toHaveBeenCalledWith({ exportId: "1", share: 0.4 });
    unsubscribe();
    expect(listeners.has("export:progress")).toBe(false);
  });

  it("names the document in the unsaved-changes prompt (B13)", () => {
    void exposed!.confirmDiscard("cells.mosaic");
    expect(invoke).toHaveBeenCalledWith(
      "mosaic:confirm-discard",
      "cells.mosaic",
    );
  });

  it("forwards a changed folder and File ▸ Open Recent Folder as the path", () => {
    const onChanged = vi.fn();
    const onOpenRecent = vi.fn();
    exposed!.onFolderChanged(onChanged);
    exposed!.onOpenRecentFolder(onOpenRecent);
    listeners.get("folders:changed")!({}, "/lab/a");
    listeners.get("menu:open-recent-folder")!({}, "/lab/b");
    expect(onChanged.mock.calls).toEqual([["/lab/a"]]);
    expect(onOpenRecent.mock.calls).toEqual([["/lab/b"]]);
  });

  it("gives the path of a dropped file, whose server main may ask from then on", () => {
    expect(exposed!.pathOfFile(new File([], "a.png"))).toBe("/dropped/a.png");
    expect(send).toHaveBeenCalledWith("mosaic:trust-path", "/dropped/a.png");
  });
});
