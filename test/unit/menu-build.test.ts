import type { BrowserWindow, MenuItemConstructorOptions } from "electron";
import { describe, it, expect, vi } from "vitest";
import {
  buildMenuTemplate,
  installMenu,
  installMenuWithoutWindow,
} from "../../src/main/menu";

const installed = vi.hoisted(() =>
  vi.fn<(template: MenuItemConstructorOptions[]) => void>(),
);
vi.mock("electron", () => ({
  Menu: { buildFromTemplate: installed, setApplicationMenu: () => {} },
}));

function itemsOf(
  parent: MenuItemConstructorOptions | undefined,
): MenuItemConstructorOptions[] {
  return parent?.submenu as MenuItemConstructorOptions[];
}

function itemNamed(
  items: MenuItemConstructorOptions[],
  label: string,
): MenuItemConstructorOptions | undefined {
  return items.find((item) => item.label === label);
}

/** What a click calls; Electron's own arguments play no part here. */
function click(item: MenuItemConstructorOptions | undefined): void {
  (item?.click as (() => void) | undefined)?.();
}

const TAB = {
  id: "a",
  title: "Untitled",
  dirty: false,
  canUndo: false,
  canRedo: false,
};

describe("buildMenuTemplate", () => {
  it("includes File submenu with New/Open/Save/Save As/Export and accelerators", () => {
    const send = vi.fn();
    const tpl = buildMenuTemplate({ isMac: false, send });
    const file = tpl.find((m) => (m.label ?? "").toLowerCase() === "file");
    expect(file).toBeDefined();
    const submenuArr = file?.submenu as {
      label?: string;
      accelerator?: string;
      click?: () => void;
    }[];
    const labels = submenuArr.map((x) => x.label ?? "");
    expect(labels).toEqual(
      expect.arrayContaining(["New", "Open…", "Save", "Save As…"]),
    );
    const newItem = submenuArr.find((x) => x.label === "New");
    expect(newItem?.accelerator).toBe("CommandOrControl+N");
    newItem?.click?.();
    expect(send).toHaveBeenCalledWith("menu:new");
  });

  it("uses Cmd shortcuts on macOS and adds the app menu", () => {
    const tpl = buildMenuTemplate({ isMac: true, send: vi.fn() });
    expect((tpl[0]?.label ?? "").toLowerCase()).toBe("mosaic builder");
    const file = tpl.find((m) => (m.label ?? "").toLowerCase() === "file");
    const submenuArr = file?.submenu as {
      label?: string;
      accelerator?: string;
    }[];
    const open = submenuArr.find((x) => x.label === "Open…");
    expect(open?.accelerator).toBe("CommandOrControl+O");
  });

  it("Edit menu has Undo/Redo with Cmd-Z / Cmd-Shift-Z that send IPC events", () => {
    const send = vi.fn();
    const tpl = buildMenuTemplate({ isMac: false, send });
    const edit = tpl.find((m) => (m.label ?? "").toLowerCase() === "edit");
    const items = edit?.submenu as {
      label?: string;
      accelerator?: string;
      click?: () => void;
    }[];
    const undo = items.find((x) => x.label === "Undo");
    const redo = items.find((x) => x.label === "Redo");
    expect(undo?.accelerator).toBe("CommandOrControl+Z");
    expect(redo?.accelerator).toBe("CommandOrControl+Shift+Z");
    undo?.click?.();
    redo?.click?.();
    expect(send).toHaveBeenCalledWith("menu:undo");
    expect(send).toHaveBeenCalledWith("menu:redo");
  });

  it("grays Undo and Redo while the active tab has nothing for them", () => {
    const enabled = (activeTabId: string): unknown[] => {
      const tpl = buildMenuTemplate({
        isMac: false,
        send: vi.fn(),
        tabs: [
          { ...TAB, id: "a", canUndo: true },
          { ...TAB, id: "b", canRedo: true },
        ],
        activeTabId,
      });
      const edit = itemsOf(itemNamed(tpl, "Edit"));
      return ["Undo", "Redo"].map((name) => itemNamed(edit, name)?.enabled);
    };
    expect(enabled("a")).toEqual([true, false]);
    expect(enabled("b")).toEqual([false, true]);
  });

  it("names the app as its window does, not as its package", () => {
    const [appMenu] = buildMenuTemplate({ isMac: true, send: vi.fn() });
    const named = itemsOf(appMenu).filter((item) => item.label !== undefined);
    expect(named.map((item) => [item.role, item.label])).toEqual([
      ["about", "About Mosaic Builder"],
      ["hide", "Hide Mosaic Builder"],
      ["quit", "Quit Mosaic Builder"],
    ]);
  });

  it("View menu binds ⌘+/⌘−/⌘0/⌘1 to canvas zoom events, not webpage-zoom roles", () => {
    const send = vi.fn();
    const tpl = buildMenuTemplate({ isMac: true, send });
    const view = tpl.find((m) => (m.label ?? "").toLowerCase() === "view");
    const items = view?.submenu as {
      label?: string;
      role?: string;
      accelerator?: string;
      click?: () => void;
    }[];
    // The Electron roles would double-bind the same accelerators and zoom
    // the whole UI instead of the figure.
    const roles = items.map((x) => x.role).filter(Boolean);
    expect(roles).not.toContain("resetZoom");
    expect(roles).not.toContain("zoomIn");
    expect(roles).not.toContain("zoomOut");
    const zoomIn = items.find((x) => x.label === "Zoom In");
    const zoomOut = items.find((x) => x.label === "Zoom Out");
    const fit = items.find((x) => x.label === "Zoom to Fit");
    const actual = items.find((x) => x.label === "Actual Size");
    expect(zoomIn?.accelerator).toBe("CommandOrControl+=");
    expect(zoomOut?.accelerator).toBe("CommandOrControl+-");
    expect(fit?.accelerator).toBe("CommandOrControl+0");
    expect(actual?.accelerator).toBe("CommandOrControl+1");
    zoomIn?.click?.();
    zoomOut?.click?.();
    fit?.click?.();
    actual?.click?.();
    expect(send).toHaveBeenCalledWith("menu:zoom-in");
    expect(send).toHaveBeenCalledWith("menu:zoom-out");
    expect(send).toHaveBeenCalledWith("menu:zoom-fit");
    expect(send).toHaveBeenCalledWith("menu:zoom-actual");
  });

  it("File ▸ Close Tab is ⌘W and Close Window is ⌘⇧W; only Windows/Linux list Quit there (B13)", () => {
    const send = vi.fn();
    for (const isMac of [true, false]) {
      const tpl = buildMenuTemplate({ isMac, send });
      const file = tpl.find((m) => m.label === "File");
      const items = file?.submenu as {
        label?: string;
        role?: string;
        accelerator?: string;
        click?: () => void;
      }[];
      const closeTab = items.find((x) => x.label === "Close Tab");
      const closeWindow = items.find((x) => x.label === "Close Window");
      expect(closeTab?.accelerator).toBe("CommandOrControl+W");
      expect(closeTab?.role).toBeUndefined();
      expect(closeWindow?.role).toBe("close");
      expect(closeWindow?.accelerator).toBe("CommandOrControl+Shift+W");
      expect(items.some((x) => x.role === "quit")).toBe(!isMac);
      closeTab?.click?.();
    }
    expect(send).toHaveBeenCalledWith("menu:close-tab");
  });

  it("Window menu lists the open tabs, checks the active one and switches on click (B16)", () => {
    const send = vi.fn();
    const selectTab = vi.fn();
    const tpl = buildMenuTemplate({
      isMac: true,
      send,
      tabs: [
        { ...TAB, id: "a", title: "A&B.mosaic" },
        { ...TAB, id: "b", title: "Untitled 2", dirty: true },
      ],
      activeTabId: "b",
      selectTab,
    });
    const win = tpl.find((m) => m.label === "Window");
    const items = win?.submenu as {
      label?: string;
      type?: string;
      checked?: boolean;
      accelerator?: string;
      click?: () => void;
    }[];
    const a = items.find((x) => x.label === "A&&B.mosaic");
    const b = items.find((x) => x.label === "Untitled 2");
    expect(a?.type).toBe("radio");
    expect(a?.checked).toBe(false);
    expect(b?.checked).toBe(true);
    a?.click?.();
    expect(selectTab).toHaveBeenCalledWith("a");
    const next = items.find((x) => x.label === "Show Next Tab");
    const prev = items.find((x) => x.label === "Show Previous Tab");
    // The keys live in the renderer; a menu accelerator would fire twice.
    expect(next?.accelerator).toBeUndefined();
    next?.click?.();
    prev?.click?.();
    expect(send).toHaveBeenCalledWith("menu:next-tab");
    expect(send).toHaveBeenCalledWith("menu:prev-tab");
  });

  it("File ▸ Open Folder… is ⇧⌘O and comes right after Open…", () => {
    const send = vi.fn();
    const file = itemsOf(
      itemNamed(buildMenuTemplate({ isMac: true, send }), "File"),
    );
    expect(file.map((item) => item.label).slice(1, 4)).toEqual([
      "Open…",
      "Open Folder…",
      "Open Recent Folder",
    ]);
    const openFolder = itemNamed(file, "Open Folder…");
    expect(openFolder?.accelerator).toBe("CommandOrControl+Shift+O");
    click(openFolder);
    expect(send).toHaveBeenCalledWith("menu:open-folder");
  });

  it("File ▸ Open Recent Folder lists the folders, with Clear list at the bottom", () => {
    const send = vi.fn();
    const openRecentFolder = vi.fn();
    const tpl = buildMenuTemplate({
      isMac: true,
      send,
      recentFolders: [
        { path: "/lab/figure 1", label: "figure 1" },
        { path: "/lab/R&D", label: "R&D" },
      ],
      openRecentFolder,
    });
    const recent = itemNamed(
      itemsOf(itemNamed(tpl, "File")),
      "Open Recent Folder",
    );
    expect(recent?.enabled).toBe(true);
    const items = itemsOf(recent);
    // A menu shows "&&" as "&" and swallows a single one.
    expect(items.map((item) => item.label ?? item.type)).toEqual([
      "figure 1",
      "R&&D",
      "separator",
      "Clear list",
    ]);
    click(items[1]);
    expect(openRecentFolder).toHaveBeenCalledWith("/lab/R&D");
    click(items[3]);
    expect(send).toHaveBeenCalledWith("menu:clear-recent-folders");
  });

  it("File ▸ Open Recent Folder is gray without folders", () => {
    const tpl = buildMenuTemplate({ isMac: true, send: vi.fn() });
    const file = itemsOf(itemNamed(tpl, "File"));
    expect(itemNamed(file, "Open Recent Folder")?.enabled).toBe(false);
  });
});

describe("View ▸ Reload", () => {
  const reload = (args: { canReload?: boolean }) =>
    itemsOf(
      itemNamed(
        buildMenuTemplate({ isMac: false, send: vi.fn(), ...args }),
        "View",
      ),
    ).find((item) => item.role === "reload");

  it("is for development only: it drops every tab without asking", () => {
    expect(reload({})).toBeUndefined();
    expect(reload({ canReload: true })).toBeDefined();
  });
});

describe("installMenuWithoutWindow", () => {
  function install() {
    const openWindow = vi.fn();
    installMenuWithoutWindow(openWindow);
    return { openWindow, tpl: installed.mock.lastCall![0] };
  }

  it("offers only what can open a window", () => {
    const { tpl } = install();
    const offered = ["File", "Edit", "View", "Window"].flatMap((name) =>
      itemsOf(itemNamed(tpl, name))
        .filter((item) => item.type !== "separator" && item.enabled !== false)
        .map((item) => item.label),
    );
    expect(offered).toEqual(["New", "Open…", "Open Folder…"]);
  });

  it("leaves the app's own menu as it is", () => {
    const { tpl } = install();
    const quit = itemsOf(tpl[0]).find((item) => item.role === "quit");
    expect(quit?.enabled).toBeUndefined();
  });

  it("hands on what was chosen, for the new window", () => {
    const { openWindow, tpl } = install();
    const file = itemsOf(itemNamed(tpl, "File"));
    click(itemNamed(file, "New"));
    click(itemNamed(file, "Open…"));
    expect(openWindow.mock.calls).toEqual([["menu:new"], ["menu:open"]]);
  });
});

describe("installMenu", () => {
  function fakeWindow() {
    const send = vi.fn();
    const window = { isDestroyed: () => false, webContents: { send } };
    return { window: window as unknown as BrowserWindow, send };
  }

  /** The labels of the last installed menu's tabs and recent folders. */
  function shown(): { tabs: string[]; checked: string[]; folders: string[] } {
    const tpl = installed.mock.lastCall![0];
    const tabs = itemsOf(itemNamed(tpl, "Window")).filter(
      (item) => item.type === "radio",
    );
    const file = itemsOf(itemNamed(tpl, "File"));
    const folders = itemsOf(itemNamed(file, "Open Recent Folder"));
    return {
      tabs: tabs.map((item) => item.label!),
      checked: tabs.filter((item) => item.checked).map((item) => item.label!),
      folders: folders.slice(0, -2).map((item) => item.label!),
    };
  }

  const tabs = [
    { ...TAB, id: "a", title: "cells.mosaic" },
    { ...TAB, id: "b", title: "Untitled 2" },
  ];
  const recentFolders = [{ path: "/lab/figure 1", label: "figure 1" }];

  it("keeps the tabs when the folders change, and the folders when the tabs do", () => {
    const { window } = fakeWindow();
    installMenu(window, { tabs, activeTabId: "b" });
    installMenu(window, { recentFolders });
    expect(shown()).toEqual({
      tabs: ["cells.mosaic", "Untitled 2"],
      checked: ["Untitled 2"],
      folders: ["figure 1"],
    });
    installMenu(window, { tabs: tabs.slice(0, 1), activeTabId: "a" });
    expect(shown()).toEqual({
      tabs: ["cells.mosaic"],
      checked: ["cells.mosaic"],
      folders: ["figure 1"],
    });
  });

  it("installs no new menu while its content is the same", () => {
    const { window } = fakeWindow();
    installMenu(window, { recentFolders });
    installed.mockClear();
    installMenu(window, { recentFolders: [{ ...recentFolders[0]! }] });
    expect(installed).not.toHaveBeenCalled();
  });

  it("sends the chosen folder's path to the window", () => {
    const { window, send } = fakeWindow();
    installMenu(window, { recentFolders });
    const file = itemsOf(itemNamed(installed.mock.lastCall![0], "File"));
    click(itemsOf(itemNamed(file, "Open Recent Folder"))[0]);
    expect(send).toHaveBeenCalledWith(
      "menu:open-recent-folder",
      "/lab/figure 1",
    );
  });
});
