import { describe, it, expect, vi, beforeEach } from "vitest";
import type {
  BrowserWindow,
  ContextMenuParams,
  MenuItemConstructorOptions,
} from "electron";
import {
  buildEditMenuTemplate,
  installEditMenu,
} from "../../src/main/edit-menu";

const opened = vi.fn<(roles: unknown[], window: unknown) => void>();

vi.mock("electron", () => ({
  Menu: {
    buildFromTemplate: (template: MenuItemConstructorOptions[]) => ({
      popup: (options: { window: unknown }) =>
        opened(
          template.map((item) => item.role),
          options.window,
        ),
    }),
  },
}));

type RightClick = Pick<ContextMenuParams, "isEditable" | "editFlags">;

function windowWithEditMenu() {
  const listeners = new Map<
    string,
    (event: unknown, params: RightClick) => void
  >();
  const window = {
    webContents: {
      on: (name: string, fn: (event: unknown, params: RightClick) => void) =>
        listeners.set(name, fn),
    },
  };
  installEditMenu(window as unknown as BrowserWindow);
  const rightClick = (isEditable: boolean) =>
    listeners.get("context-menu")!(
      {},
      {
        isEditable,
        editFlags: {
          canUndo: false,
          canRedo: false,
          canCut: true,
          canCopy: true,
          canPaste: true,
          canDelete: true,
          canSelectAll: true,
          canEditRichly: false,
        },
      },
    );
  return { window, rightClick };
}

beforeEach(() => {
  opened.mockClear();
});

describe("the text fields' menu", () => {
  it("lists Cut, Copy and Paste, each gray when it can't run (B20)", () => {
    // Nothing is selected: there is nothing to cut or copy.
    expect(
      buildEditMenuTemplate({ canCut: false, canCopy: false, canPaste: true }),
    ).toEqual([
      { role: "cut", enabled: false },
      { role: "copy", enabled: false },
      { role: "paste", enabled: true },
    ]);
    expect(
      buildEditMenuTemplate({ canCut: false, canCopy: true, canPaste: false }),
    ).toEqual([
      { role: "cut", enabled: false },
      { role: "copy", enabled: true },
      { role: "paste", enabled: false },
    ]);
  });

  it("opens in its window on a right-click in an editable field (B20)", () => {
    const { window, rightClick } = windowWithEditMenu();
    rightClick(true);
    expect(opened).toHaveBeenCalledTimes(1);
    expect(opened).toHaveBeenCalledWith(["cut", "copy", "paste"], window);
  });

  it("doesn't open on anything else", () => {
    const { rightClick } = windowWithEditMenu();
    rightClick(false);
    expect(opened).not.toHaveBeenCalled();
  });
});
