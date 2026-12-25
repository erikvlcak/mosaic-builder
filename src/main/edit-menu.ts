import {
  Menu,
  type BrowserWindow,
  type EditFlags,
  type MenuItemConstructorOptions,
} from "electron";

export function buildEditMenuTemplate(
  flags: Pick<EditFlags, "canCut" | "canCopy" | "canPaste">,
): MenuItemConstructorOptions[] {
  return [
    { role: "cut", enabled: flags.canCut },
    { role: "copy", enabled: flags.canCopy },
    { role: "paste", enabled: flags.canPaste },
  ];
}

/**
 * Electron shows no menu of its own in a text field (right-click menu, design
 * D21). This event doesn't fire when the page cancels its `contextmenu`, so
 * two menus never open together.
 */
export function installEditMenu(window: BrowserWindow): void {
  window.webContents.on("context-menu", (_event, params) => {
    if (!params.isEditable) return;
    // No `frame`: on macOS it would add Writing Tools, AutoFill and Services.
    Menu.buildFromTemplate(buildEditMenuTemplate(params.editFlags)).popup({
      window,
    });
  });
}
