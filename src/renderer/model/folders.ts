import {
  foldersTo,
  isSameOrInTree,
  isTreeFile,
  pathKey,
  samePath,
} from "./paths";
import { sameValue } from "./same-value";

/**
 * The folders of a document's file tree. Not part of `FigureState`: Undo never
 * changes them (file tree, design D12). Every function gives `set` itself back
 * when nothing changes.
 */
export interface FolderSet {
  /**
   * In the order they are listed. None is in the tree of another one. A hidden
   * folder can lie in another one, whose tree doesn't have it.
   */
  readonly open: readonly string[];
  /** Open folders and subfolders, also those below a collapsed one. */
  readonly expanded: readonly string[];
}

export const NO_FOLDERS: FolderSet = { open: [], expanded: [] };

/** The same folders in the same order, however they are spelled. */
export function sameFolders(
  a: readonly string[],
  b: readonly string[],
): boolean {
  return sameValue(a.map(pathKey), b.map(pathKey));
}

export function openFolder(set: FolderSet, folder: string): FolderSet {
  const same = set.open.find((o) => samePath(o, folder));
  if (same !== undefined) return withExpanded(set, [same]);
  if (isTreeFile(set.open, folder)) {
    return withExpanded(expandTo(set, folder), [folder]);
  }
  const firstInside = set.open.find((o) => isTreeFile([folder], o));
  const open =
    firstInside === undefined
      ? [...set.open, folder]
      : set.open.flatMap((o) => {
          if (o === firstInside) return [folder];
          return isTreeFile([folder], o) ? [] : [o];
        });
  return withExpanded({ ...set, open }, [folder]);
}

/** Only for a folder of `open`. What was expanded in it is forgotten. */
export function closeFolder(set: FolderSet, folder: string): FolderSet {
  const key = pathKey(folder);
  const open = set.open.filter((o) => pathKey(o) !== key);
  if (open.length === set.open.length) return set;
  const expanded = set.expanded.filter((e) => !isSameOrInTree(folder, e));
  return { open, expanded };
}

/** `folder` where `replaced` was: the user found it in another place. */
export function replaceFolder(
  set: FolderSet,
  replaced: string,
  folder: string,
): FolderSet {
  const at = set.open.findIndex((o) => samePath(o, replaced));
  const rest = closeFolder(set, replaced);
  const next = openFolder(rest, folder);
  // Otherwise it lies in an open folder, or holds one and took its place.
  const isAdded = next.open.length > rest.open.length;
  if (at === -1 || !isAdded) return next;
  const open = [...rest.open.slice(0, at), folder, ...rest.open.slice(at)];
  return { ...next, open };
}

/** What is expanded below stays, and shows again with the folder. */
export function toggleFolder(set: FolderSet, folder: string): FolderSet {
  const key = pathKey(folder);
  const expanded = set.expanded.filter((e) => pathKey(e) !== key);
  return expanded.length === set.expanded.length
    ? withExpanded(set, [folder])
    : { ...set, expanded };
}

/** With every folder expanded that `path` lies in, as far as the tree goes. */
export function expandTo(set: FolderSet, path: string): FolderSet {
  return withExpanded(set, foldersTo(set.open, path));
}

function withExpanded(set: FolderSet, folders: readonly string[]): FolderSet {
  const have = new Set(set.expanded.map(pathKey));
  const more = folders.filter((f) => !have.has(pathKey(f)));
  return more.length === 0
    ? set
    : { ...set, expanded: [...set.expanded, ...more] };
}
