import type {
  FileStamp,
  FolderEntry,
  FolderListing,
  OpenImagesMime,
} from "../../../preload/api";
import { basename } from "../../basename";
import type { FolderSet } from "../../model/folders";
import {
  foldersBetween,
  foldersTo,
  isInside,
  isTreeFile,
  pathKey,
  samePath,
} from "../../model/paths";

/** One line of the file tree, a depth of 0 being an open folder's. */
export type TreeRow =
  | {
      kind: "folder";
      path: string;
      name: string;
      depth: number;
      isOpenFolder: boolean;
      expanded: boolean;
    }
  | {
      kind: "file";
      path: string;
      name: string;
      depth: number;
      mime: OpenImagesMime;
      stamp: FileStamp;
      /** As in `ImageHeader`. */
      realPath?: string;
    }
  | {
      kind: "note";
      folder: string;
      depth: number;
      note: "missing" | "unreadable" | "empty";
    };

/**
 * The tree from the top, as one flat list. `listings` goes by `pathKey`. An
 * expanded folder without one is still being read, and has nothing below it. An
 * open folder that is missing says so also when it is collapsed.
 */
export function treeRows(
  folders: FolderSet,
  listings: ReadonlyMap<string, FolderListing>,
): TreeRow[] {
  const expandedKeys = new Set(folders.expanded.map(pathKey));
  const rows: TreeRow[] = [];

  function addFolder(path: string, name: string, depth: number): void {
    const key = pathKey(path);
    const expanded = expandedKeys.has(key);
    const isOpenFolder = depth === 0;
    rows.push({ kind: "folder", path, name, depth, isOpenFolder, expanded });
    const listing = listings.get(key);
    if (listing === undefined) return;
    if (!expanded && !(isOpenFolder && isMissing(listing))) return;
    const below = depth + 1;
    if (!listing.ok || listing.entries.length === 0) {
      const note = listing.ok ? "empty" : listing.reason;
      rows.push({ kind: "note", folder: path, depth: below, note });
      return;
    }
    for (const entry of listing.entries) {
      if (entry.kind === "folder") {
        addFolder(entry.path, entry.name, below);
      } else {
        rows.push({ ...entry, kind: "file", depth: below });
      }
    }
  }

  for (const path of folders.open) addFolder(path, nameOf(path), 0);
  return rows;
}

export function isMissing(listing: FolderListing | undefined): boolean {
  return listing?.ok === false && listing.reason === "missing";
}

/**
 * Whether the tree has the file, once the folders on the way are expanded. One
 * that wasn't read yet is taken to have it, or every image of a project would
 * be missing from the tree until its folders are read. Not a file that
 * `isGone`, which the app knows from trying to read it.
 */
export function canShow(
  open: readonly string[],
  listings: ReadonlyMap<string, FolderListing>,
  path: string,
  isGone = false,
): boolean {
  if (!isTreeFile(open, path)) return false;
  const folders = foldersTo(open, path).map(pathKey);
  return folders.every((folder, i) => {
    const listing = listings.get(folder);
    if (listing === undefined) return !isGone;
    const next = folders[i + 1];
    const kind = next === undefined ? "image" : "folder";
    return (
      listing.ok && keysIn(listing.entries)[kind].has(next ?? pathKey(path))
    );
  });
}

type EntryKeys = Record<FolderEntry["kind"], ReadonlySet<string>>;

const keysOfEntries = new WeakMap<readonly FolderEntry[], EntryKeys>();

/** Kept for each listing: a folder can hold thousands of files. */
function keysIn(entries: readonly FolderEntry[]): EntryKeys {
  const known = keysOfEntries.get(entries);
  if (known !== undefined) return known;
  const keysOf = (kind: FolderEntry["kind"]): ReadonlySet<string> =>
    new Set(entries.filter((e) => e.kind === kind).map((e) => pathKey(e.path)));
  const keys = { image: keysOf("image"), folder: keysOf("folder") };
  keysOfEntries.set(entries, keys);
  return keys;
}

/** A drive, and "/", have no name but their path. */
function nameOf(folder: string): string {
  const path = folder.replace(/[\\/]+$/, "");
  return /^([a-z]:)?$/i.test(path) ? folder : basename(path);
}

/** The folders whose content shows: expanded, with every folder above them. */
export function foldersOnScreen({ open, expanded }: FolderSet): string[] {
  const keys = new Set(expanded.map(pathKey));
  return expanded.filter((folder) =>
    open.some(
      (top) =>
        samePath(top, folder) ||
        (isInside(top, folder) &&
          [top, ...foldersBetween(top, folder)].every((f) =>
            keys.has(pathKey(f)),
          )),
    ),
  );
}
