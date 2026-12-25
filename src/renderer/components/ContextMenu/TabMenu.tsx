import { GLYPHS } from "../../platform/shortcuts";
import type { Tabs } from "../../tabs/useTabs";
import { ContextMenu } from "./ContextMenu";
import { MenuDivider, MenuItem } from "./menu-items";

export interface OpenTabMenu {
  tabId: string;
  /** Where it opens, in window coordinates. */
  x: number;
  y: number;
  /** The active tab at that moment: the menu closes when it changes. */
  activeId: string;
}

interface Props {
  menu: OpenTabMenu;
  tabs: Tabs;
  onClose: () => void;
}

/** A tab, which may be in the background (right-click menu, design D19). */
export function TabMenu({ menu, tabs, onClose }: Props): JSX.Element {
  const { tabId, x, y } = menu;
  // The keys act on the active tab, whichever one was clicked.
  const keys = (...parts: string[]): { shortcut?: string } =>
    tabId === tabs.activeId ? { shortcut: GLYPHS.chord(...parts) } : {};
  const { mod, shift } = GLYPHS;
  return (
    <ContextMenu x={x} y={y} label="Tab" onClose={onClose}>
      <MenuItem
        label="Save"
        {...keys(mod, "S")}
        onSelect={() => void tabs.handleOf(tabId)?.save()}
      />
      <MenuItem
        label="Save As…"
        {...keys(shift, mod, "S")}
        onSelect={() => tabs.handleOf(tabId)?.handleMenuEvent("menu:save-as")}
      />
      <MenuDivider />
      <MenuItem
        label="Close"
        {...keys(mod, "W")}
        onSelect={() => void tabs.closeTab(tabId)}
      />
      <MenuItem
        label="Close others"
        disabled={tabs.infos.length === 1}
        onSelect={() => void tabs.closeOthers(tabId)}
      />
    </ContextMenu>
  );
}
