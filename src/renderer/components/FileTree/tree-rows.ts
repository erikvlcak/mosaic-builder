import type {
  FileStamp,
  FolderListing,
  OpenImagesMime,
} from "../../../preload/api";
import { basename } from "../../basename";
import type { FolderSet } from "../../model/folders";
import { foldersBetween, isInside, pathKey } from "../../model/paths";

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
    }
  | {
      kind: "note";
      folder: string;
      depth: number;
      note: "missing" | "unreadable" | "empty";
    };

/**
 * The tree from the top, as one flat list. `listings` goes by `pathKey`. An
 * expanded folder without one is still being read, and has nothing below it.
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
    const listing = expanded ? listings.get(key) : undefined;
    if (listing === undefined) return;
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
        const { path, name, mime, stamp } = entry;
        rows.push({ kind: "file", path, name, depth: below, mime, stamp });
      }
    }
  }

  for (const path of folders.open) addFolder(path, nameOf(path), 0);
  return rows;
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
        pathKey(top) === pathKey(folder) ||
        (isInside(top, folder) &&
          [top, ...foldersBetween(top, folder)].every((f) =>
            keys.has(pathKey(f)),
          )),
    ),
  );
}
