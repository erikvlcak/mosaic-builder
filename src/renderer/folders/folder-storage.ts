import type { FolderSet } from "../model/folders";
import { pathKey } from "../model/paths";

/*
 * What the window remembers of folders, for all projects (file tree, design
 * D10, D11). Like the theme, it is best-effort: `localStorage` can throw, and
 * what it holds can be broken.
 */

const RECENT_KEY = "mosaic-recent-folders";
const LAST_OPEN_KEY = "mosaic-last-open-folders";
const MAX_RECENT = 10;

/** Newest first, also those that are gone: a drive can come back. */
export function readRecent(): readonly string[] {
  const stored = read(RECENT_KEY);
  return isPaths(stored) ? stored : [];
}

export function writeRecent(folders: readonly string[]): void {
  write(RECENT_KEY, folders);
}

export function withRecent(
  folders: readonly string[],
  folder: string,
): readonly string[] {
  const others = folders.filter((f) => pathKey(f) !== pathKey(folder));
  return [folder, ...others].slice(0, MAX_RECENT);
}

/** The folders of the document that had some last. */
export function readLastOpen(): FolderSet | null {
  const stored = read(LAST_OPEN_KEY) as Partial<FolderSet> | null;
  const { open, expanded } = stored ?? {};
  return isPaths(open) && isPaths(expanded) ? { open, expanded } : null;
}

export function writeLastOpen(folders: FolderSet): void {
  write(LAST_OPEN_KEY, folders);
}

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The folders are then remembered until the app is closed.
  }
}

function isPaths(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((v) => typeof v === "string");
}
