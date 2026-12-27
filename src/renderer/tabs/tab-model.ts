import { basename } from "../basename";
import { pathKey } from "../model/paths";

/** What the shell knows about a tab without reaching into its document. */
export interface TabInfo {
  id: string;
  /** 1 → "Untitled", n → "Untitled n". Fixed at creation (design D12). */
  untitledN: number;
  path: string | null;
  dirty: boolean;
  /** No path and never edited: Open may load into it (design D13). */
  untouched: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

export function tabTitle(tab: Pick<TabInfo, "untitledN" | "path">): string {
  if (tab.path !== null) return basename(tab.path);
  return tab.untitledN === 1 ? "Untitled" : `Untitled ${tab.untitledN}`;
}

/**
 * The lowest untitled number no open untitled tab uses, so closing every
 * tab and starting over gives "Untitled" again (B13). A saved tab keeps its
 * number but no longer shows it, so it doesn't reserve one.
 */
export function nextUntitledN(tabs: readonly TabInfo[]): number {
  const used = new Set(
    tabs.filter((t) => t.path === null).map((t) => t.untitledN),
  );
  let n = 1;
  while (used.has(n)) n++;
  return n;
}

/** Wraps around at both ends (B16). */
export function neighbourTabId(
  ids: readonly string[],
  activeId: string,
  dir: 1 | -1,
): string {
  const i = ids.indexOf(activeId);
  if (i === -1 || ids.length === 0) return activeId;
  return ids[(i + dir + ids.length) % ids.length]!;
}

/**
 * The tab that becomes active once `closingId` is gone: unchanged when a
 * background tab closes, else the right neighbour, else the left one; null
 * when no tab is left (the caller then opens a fresh untitled tab).
 */
export function activeAfterClose(
  ids: readonly string[],
  closingId: string,
  activeId: string,
): string | null {
  if (closingId !== activeId) return activeId;
  const i = ids.indexOf(closingId);
  const rest = ids.filter((id) => id !== closingId);
  if (rest.length === 0) return null;
  return rest[Math.min(i, rest.length - 1)]!;
}

export type OpenTarget =
  | { kind: "switch"; tabId: string }
  | { kind: "into-active" }
  | { kind: "new-tab" };

/** Where a just-picked .mosaic goes (design D13, B12). */
export function resolveOpenTarget(
  tabs: readonly TabInfo[],
  activeId: string,
  path: string,
): OpenTarget {
  const key = pathKey(path);
  const open = tabs.find((t) => t.path !== null && pathKey(t.path) === key);
  if (open !== undefined) return { kind: "switch", tabId: open.id };
  const active = tabs.find((t) => t.id === activeId);
  if (active?.untouched === true) return { kind: "into-active" };
  return { kind: "new-tab" };
}

export interface TabKey {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/**
 * Ctrl+Tab / Ctrl+Shift+Tab everywhere, plus ⌘⇧] / ⌘⇧[ on macOS (D17).
 * Brackets match on `code`: with Shift held, `key` is "}" / "{" on a US
 * layout and something else elsewhere.
 */
export function resolveTabShortcut(
  e: TabKey,
  isMac: boolean,
): "next" | "prev" | null {
  if (e.altKey) return null;
  if (e.key === "Tab" && e.ctrlKey && !e.metaKey) {
    return e.shiftKey ? "prev" : "next";
  }
  if (isMac && e.metaKey && e.shiftKey && !e.ctrlKey) {
    if (e.code === "BracketRight") return "next";
    if (e.code === "BracketLeft") return "prev";
  }
  return null;
}

/** The ids by which a tab and its figure name each other on the page. */
export const tabId = (id: string): string => `tab-of-${id}`;
export const figureId = (id: string): string => `figure-of-${id}`;
