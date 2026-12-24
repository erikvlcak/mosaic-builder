import {
  Menu,
  type BrowserWindow,
  type MenuItemConstructorOptions,
} from "electron";
import {
  MENU_EVENTS,
  SELECT_TAB_CHANNEL,
  type MenuEvent,
  type TabSummary,
} from "../preload/api";

export interface BuildMenuArgs {
  isMac: boolean;
  /** Sends a menu event to the renderer. Injected for testability. */
  send: (event: MenuEvent) => void;
  /** The open tabs, listed in the Window menu (design D17). */
  tabs?: readonly TabSummary[];
  activeTabId?: string | null;
  /** Window ▸ <tab name>. Injected for testability. */
  selectTab?: (tabId: string) => void;
}

export function buildMenuTemplate({
  isMac,
  send,
  tabs = [],
  activeTabId = null,
  selectTab = () => {},
}: BuildMenuArgs): MenuItemConstructorOptions[] {
  const file: MenuItemConstructorOptions = {
    label: "File",
    submenu: [
      {
        label: "New",
        accelerator: "CommandOrControl+N",
        click: () => send(MENU_EVENTS.new),
      },
      {
        label: "Open…",
        accelerator: "CommandOrControl+O",
        click: () => send(MENU_EVENTS.open),
      },
      { type: "separator" },
      {
        label: "Save",
        accelerator: "CommandOrControl+S",
        click: () => send(MENU_EVENTS.save),
      },
      {
        label: "Save As…",
        accelerator: "CommandOrControl+Shift+S",
        click: () => send(MENU_EVENTS.saveAs),
      },
      { type: "separator" },
      { label: "Export as PNG…", click: () => send(MENU_EVENTS.exportPng) },
      { label: "Export as JPEG…", click: () => send(MENU_EVENTS.exportJpeg) },
      { label: "Export as TIFF…", click: () => send(MENU_EVENTS.exportTiff) },
      { label: "Export as PDF…", click: () => send(MENU_EVENTS.exportPdf) },
      { type: "separator" },
      // ⌘W closes the tab, not the window (design D14).
      {
        label: "Close Tab",
        accelerator: "CommandOrControl+W",
        click: () => send(MENU_EVENTS.closeTab),
      },
      {
        label: "Close Window",
        role: "close" as const,
        accelerator: "CommandOrControl+Shift+W",
      },
      ...(isMac
        ? []
        : [{ type: "separator" as const }, { role: "quit" as const }]),
    ],
  };
  const edit: MenuItemConstructorOptions = {
    label: "Edit",
    submenu: [
      {
        label: "Undo",
        accelerator: "CommandOrControl+Z",
        click: () => send(MENU_EVENTS.undo),
      },
      {
        label: "Redo",
        accelerator: "CommandOrControl+Shift+Z",
        click: () => send(MENU_EVENTS.redo),
      },
      { type: "separator" },
      { role: "cut" },
      { role: "copy" },
      { role: "paste" },
      { role: "selectAll" },
    ],
  };
  // Canvas zoom, NOT webpage zoom: the resetZoom/zoomIn/zoomOut roles are
  // deliberately absent — they'd double-bind ⌘+/⌘−/⌘0 against these items
  // and scale the whole UI instead of the figure.
  const view: MenuItemConstructorOptions = {
    label: "View",
    submenu: [
      { role: "reload" },
      { role: "toggleDevTools" },
      { type: "separator" },
      {
        label: "Zoom In",
        accelerator: "CommandOrControl+=",
        click: () => send(MENU_EVENTS.zoomIn),
      },
      {
        label: "Zoom Out",
        accelerator: "CommandOrControl+-",
        click: () => send(MENU_EVENTS.zoomOut),
      },
      {
        label: "Zoom to Fit",
        accelerator: "CommandOrControl+0",
        click: () => send(MENU_EVENTS.zoomFit),
      },
      {
        label: "Actual Size",
        accelerator: "CommandOrControl+1",
        click: () => send(MENU_EVENTS.zoomActual),
      },
      { type: "separator" },
      { role: "togglefullscreen" },
    ],
  };
  // Next/Previous carry no accelerator: Ctrl+Tab and ⌘⇧]/⌘⇧[ are handled
  // in the renderer (resolveTabShortcut), and a menu binding would fire too.
  const windowMenu: MenuItemConstructorOptions = {
    label: "Window",
    submenu: [
      { role: "minimize" },
      { type: "separator" },
      { label: "Show Next Tab", click: () => send(MENU_EVENTS.nextTab) },
      { label: "Show Previous Tab", click: () => send(MENU_EVENTS.prevTab) },
      ...(tabs.length > 0 ? [{ type: "separator" as const }] : []),
      ...tabs.map(
        (t): MenuItemConstructorOptions => ({
          label: t.title,
          // Radio, not checkbox: Electron toggles a checkbox on click, so
          // choosing the active tab would uncheck it.
          type: "radio",
          checked: t.id === activeTabId,
          click: () => selectTab(t.id),
        }),
      ),
    ],
  };
  const help: MenuItemConstructorOptions = {
    label: "Help",
    submenu: [{ label: "About Mosaic Builder", role: "about" }],
  };
  if (isMac) {
    const appMenu: MenuItemConstructorOptions = {
      label: "Mosaic Builder",
      submenu: [
        { role: "about" },
        { type: "separator" },
        { role: "services" },
        { type: "separator" },
        { role: "hide" },
        { role: "hideOthers" },
        { role: "unhide" },
        { type: "separator" },
        { role: "quit" },
      ],
    };
    return [appMenu, file, edit, view, windowMenu, help];
  }
  return [file, edit, view, windowMenu, help];
}

/** Rebuilt on every tab-list change so the Window menu stays current. */
export function installMenu(
  window: BrowserWindow,
  tabs: readonly TabSummary[] = [],
  activeTabId: string | null = null,
): void {
  const isMac = process.platform === "darwin";
  // On macOS the menu outlives its window (⌘⇧W), and ⌘W or a stale
  // Window ▸ <tab> item would reach a destroyed webContents.
  const send = (event: MenuEvent): void => {
    if (!window.isDestroyed()) window.webContents.send("menu:event", event);
  };
  const selectTab = (tabId: string): void => {
    if (!window.isDestroyed()) {
      window.webContents.send(SELECT_TAB_CHANNEL, tabId);
    }
  };
  const tpl = buildMenuTemplate({ isMac, send, tabs, activeTabId, selectTab });
  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}
