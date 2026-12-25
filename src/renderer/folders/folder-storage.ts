import type { FolderSet } from "../model/folders";
import { samePath } from "../model/paths";
import { readStored, writeStored } from "../stored-json";

/*
 * What the window remembers of folders, for all projects (file tree, design
 * D10, D11).
 */

const RECENT_KEY = "mosaic-recent-folders";
const LAST_OPEN_KEY = "mosaic-last-open-folders";
const MAX_RECENT = 10;

/** Newest first, also those that are gone: a drive can come back. */
export function readRecent(): readonly string[] {
  const stored = readStored(RECENT_KEY);
  return isPaths(stored) ? stored : [];
}

export function writeRecent(folders: readonly string[]): void {
  writeStored(RECENT_KEY, folders);
}

export function withRecent(
  folders: readonly string[],
  folder: string,
): readonly string[] {
  const others = folders.filter((f) => !samePath(f, folder));
  return [folder, ...others].slice(0, MAX_RECENT);
}

/** The folders of the document that had some last. */
export function readLastOpen(): FolderSet | null {
  const stored = readStored(LAST_OPEN_KEY) as Partial<FolderSet> | null;
  const { open, expanded } = stored ?? {};
  return isPaths(open) && isPaths(expanded) ? { open, expanded } : null;
}

export function writeLastOpen(folders: FolderSet): void {
  writeStored(LAST_OPEN_KEY, folders);
}

function isPaths(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((v) => typeof v === "string");
}
