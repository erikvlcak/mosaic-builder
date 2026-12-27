import {
  Menu,
  type BrowserWindow,
  type MenuItemConstructorOptions,
} from "electron";
import {
  MENU_EVENT_CHANNEL,
  MENU_EVENTS,
  OPEN_RECENT_FOLDER_CHANNEL,
  SELECT_TAB_CHANNEL,
  type MenuEvent,
  type RecentFolder,
  type TabSummary,
} from "../preload/api";
import { sameValue } from "../renderer/model/same-value";

export interface BuildMenuArgs {
  isMac: boolean;
  /** Sends a menu event to the renderer. Injected for testability. */
  send: (event: MenuEvent) => void;
  /** The open tabs, listed in the Window menu (design D17). */
  tabs?: readonly TabSummary[];
  activeTabId?: string | null;
  /** Window ▸ <tab name>. Injected for testability. */
  selectTab?: (tabId: string) => void;
  /** Newest first. */
  recentFolders?: readonly RecentFolder[];
  /** File ▸ Open Recent Folder ▸ <folder>. Injected for testability. */
  openRecentFolder?: (folder: string) => void;
  /** For development: a reload drops every tab without asking. */
  canReload?: boolean;
}

/**
 * A single "&" marks the next letter as a shortcut and isn't shown, on macOS
 * either.
 */
function asLabel(name: string): string {
  return name.replaceAll("&", "&&");
}

export function buildMenuTemplate({
  isMac,
  send,
  tabs = [],
  activeTabId = null,
  selectTab = () => {},
  recentFolders = [],
  openRecentFolder = () => {},
  canReload = false,
}: BuildMenuArgs): MenuItemConstructorOptions[] {
  const activeTab = tabs.find((t) => t.id === activeTabId);
  const file: MenuItemConstructorOptions = {
    label: "File",
    submenu: [
      {
        id: MENU_EVENTS.new,
        label: "New",
        accelerator: "CommandOrControl+N",
        click: () => send(MENU_EVENTS.new),
      },
      {
        id: MENU_EVENTS.open,
        label: "Open…",
        accelerator: "CommandOrControl+O",
        click: () => send(MENU_EVENTS.open),
      },
      {
        id: MENU_EVENTS.openFolder,
        label: "Open Folder…",
        accelerator: "CommandOrControl+Shift+O",
        click: () => send(MENU_EVENTS.openFolder),
      },
      {
        label: "Open Recent Folder",
        enabled: recentFolders.length > 0,
        submenu: [
          ...recentFolders.map(
            (folder): MenuItemConstructorOptions => ({
              label: asLabel(folder.label),
              click: () => openRecentFolder(folder.path),
            }),
          ),
          { type: "separator" },
          {
            label: "Clear list",
            click: () => send(MENU_EVENTS.clearRecentFolders),
          },
        ],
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
        enabled: activeTab?.canUndo === true,
        click: () => send(MENU_EVENTS.undo),
      },
      {
        label: "Redo",
        accelerator: "CommandOrControl+Shift+Z",
        enabled: activeTab?.canRedo === true,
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
      ...(canReload ? [{ role: "reload" as const }] : []),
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
          label: asLabel(t.title),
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
      // Without a label, Electron names the package.
      submenu: [
        { role: "about", label: "About Mosaic Builder" },
        { type: "separator" },
        { role: "services" },
        { type: "separator" },
        { role: "hide", label: "Hide Mosaic Builder" },
        { role: "hideOthers" },
        { role: "unhide" },
        { type: "separator" },
        { role: "quit", label: "Quit Mosaic Builder" },
      ],
    };
    return [appMenu, file, edit, view, windowMenu, help];
  }
  return [file, edit, view, windowMenu, help];
}

/** What can differ from one window's menu to the next. */
type MenuContent = Pick<
  BuildMenuArgs,
  "tabs" | "activeTabId" | "recentFolders" | "canReload"
>;

const contentOf = new WeakMap<BrowserWindow, MenuContent>();

/**
 * Rebuilt whenever the tabs or the recent folders change. They arrive apart,
 * so what `change` leaves out stays as it was.
 */
export function installMenu(
  window: BrowserWindow,
  change: MenuContent = {},
): void {
  const before = contentOf.get(window);
  const content = { ...before, ...change };
  // The recent folders arrive on each return to the app, mostly unchanged.
  if (sameValue(content, before)) return;
  contentOf.set(window, content);
  const isMac = process.platform === "darwin";
  // On macOS the menu outlives its window (⌘⇧W), and ⌘W or a stale
  // Window ▸ <tab> item would reach a destroyed webContents.
  const sendToPage = (channel: string, value: string): void => {
    if (!window.isDestroyed()) window.webContents.send(channel, value);
  };
  const tpl = buildMenuTemplate({
    isMac,
    send: (event) => sendToPage(MENU_EVENT_CHANNEL, event),
    selectTab: (tabId) => sendToPage(SELECT_TAB_CHANNEL, tabId),
    openRecentFolder: (folder) =>
      sendToPage(OPEN_RECENT_FOLDER_CHANNEL, folder),
    ...content,
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}

/** The items, by `id`, that make sense without a window: they open one. */
const OPENS_WINDOW: ReadonlySet<string | undefined> = new Set([
  MENU_EVENTS.new,
  MENU_EVENTS.open,
  MENU_EVENTS.openFolder,
]);

/**
 * macOS keeps the app and its menu when the last window closes. `openWindow`
 * gets the chosen command, for the new window to carry out.
 */
export function installMenuWithoutWindow(
  openWindow: (command: MenuEvent) => void,
): void {
  const [appMenu, ...menus] = buildMenuTemplate({
    isMac: true,
    send: openWindow,
  });
  const tpl = menus.map((menu) => ({
    ...menu,
    submenu: (menu.submenu as MenuItemConstructorOptions[]).map((item) =>
      OPENS_WINDOW.has(item.id) || item.role === "about"
        ? item
        : { ...item, enabled: false },
    ),
  }));
  Menu.setApplicationMenu(Menu.buildFromTemplate([appMenu!, ...tpl]));
}
