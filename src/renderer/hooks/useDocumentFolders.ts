import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FolderListing, MosaicApi } from "../../preload/api";
import {
  canShow as isShown,
  foldersOnScreen,
  isMissing,
  treeRows,
  type TreeRow,
} from "../components/FileTree/tree-rows";
import {
  closeFolder,
  expandTo,
  openFolder,
  replaceFolder,
  toggleFolder,
  type FolderSet,
} from "../model/folders";
import { messageOf } from "../model/message-of";
import { isInside, isSameOrInside, isTreeFile, pathKey } from "../model/paths";
import { sameValue } from "../model/same-value";
import type { Toast } from "./useToasts";

type FolderApi = Pick<
  MosaicApi,
  | "pickFolder"
  | "listFolder"
  | "missingFolders"
  | "watchFolders"
  | "onFolderChanged"
>;

export interface DocumentFolders {
  folders: FolderSet;
  /** The tree from the top, as it is on screen. */
  rows: readonly TreeRow[];
  /**
   * Whether the tree has the file, as far as its folders have been read. One
   * that `isGone` only when its folder lists it again.
   */
  canShow: (this: void, path: string, isGone?: boolean) => boolean;
  /**
   * For files that were just read. The listing of a collapsed folder can be
   * older than they are, and says nothing about them any more.
   */
  noteFound: (this: void, paths: readonly string[]) => void;
  /** The row to scroll to and highlight: a new object each time. */
  shown: { readonly path: string } | null;
  endShown: (this: void) => void;
  /** Shows the folder where it is when it is in the tree already. */
  open: (this: void, folder: string) => void;
  /** Asks for a folder. It takes the place of the open folder `replacing`. */
  pickAndOpen: (this: void, replacing?: string) => Promise<void>;
  close: (this: void, folder: string) => void;
  toggle: (this: void, folder: string) => void;
  /** Expands the way to each file in the tree, and shows the row of the first. */
  reveal: (this: void, paths: readonly string[]) => void;
  /** For a project that was loaded. */
  replaceAll: (this: void, folders: FolderSet) => void;
}

/** In one state, so that a folder and its listing are dropped together. */
interface Tree {
  folders: FolderSet;
  /**
   * By `pathKey`. Also of collapsed folders: they expand without a flicker, and
   * an open one can be missing.
   */
  listings: ReadonlyMap<string, FolderListing>;
}

/**
 * The open folders of one document and what is in them (file tree, design D7,
 * D9). Only the active document reads and watches: main keeps a single set of
 * watched folders for the window.
 */
export function useDocumentFolders({
  api,
  initial,
  isActive,
  pushToast,
  onOpened,
  onOpenChange,
}: {
  api: FolderApi;
  initial: FolderSet;
  isActive: boolean;
  pushToast: (t: Omit<Toast, "id">) => void;
  /** Whichever way the user opened it, also when it was in the tree already. */
  onOpened: (folder: string) => void;
  /**
   * Gets the open folders whenever they change, before `open` and the others
   * return: what is dispatched next has to go by them.
   */
  onOpenChange: (open: readonly string[]) => void;
}): DocumentFolders {
  const [tree, setTree] = useState<Tree>({
    folders: initial,
    listings: new Map(),
  });
  const { folders, listings } = tree;
  const latest = useRef(tree);
  const update = useCallback((next: (tree: Tree) => Tree): void => {
    latest.current = next(latest.current);
    setTree(latest.current);
  }, []);
  const [shown, setShown] = useState<DocumentFolders["shown"]>(null);

  const reads = useRef(0);
  /** For each folder, the number of the read that its listing is from. */
  const landed = useRef(new Map<string, number>());
  const isNewest = useCallback((key: string, number: number): boolean => {
    if (number < (landed.current.get(key) ?? 0)) return false;
    landed.current.set(key, number);
    return true;
  }, []);
  const read = useCallback(
    async (folder: string): Promise<void> => {
      reads.current += 1;
      const number = reads.current;
      const listing = await api.listFolder(folder);
      const key = pathKey(folder);
      if (!isNewest(key, number)) return;
      update((now) => withListing(now, key, listing));
    },
    [api, isNewest, update],
  );
  /** Reads none of them: a collapsed folder waits until it is expanded. */
  const check = useCallback(
    async (collapsed: string[]): Promise<void> => {
      if (collapsed.length === 0) return;
      reads.current += 1;
      const number = reads.current;
      const missing = new Set(
        (await api.missingFolders(collapsed)).map(pathKey),
      );
      const keys = collapsed
        .map(pathKey)
        .filter((key) => isNewest(key, number));
      update((now) => withChecked(now, keys, missing));
    },
    [api, isNewest, update],
  );

  const onScreen = useMemo(() => foldersOnScreen(folders), [folders]);
  const collapsed = useMemo(() => collapsedOpen(folders), [folders]);
  /** Those read since they came on screen; from then on, changes are told. */
  const followed = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!isActive) {
      followed.current = new Set();
      return;
    }
    // Watched before it is read, so that no change falls between the two.
    api.watchFolders(onScreen);
    for (const folder of onScreen) {
      if (!followed.current.has(pathKey(folder))) void read(folder);
    }
    followed.current = new Set(onScreen.map(pathKey));
    void check(collapsed);

    const stopListening = api.onFolderChanged((changed) => {
      if (!followed.current.has(pathKey(changed))) return;
      void read(changed);
      // A folder that went away took the watchers of those in it along. It alone
      // tells that it is back.
      const failed = onScreen.filter(
        (folder) =>
          isInside(changed, folder) &&
          latest.current.listings.get(pathKey(folder))?.ok === false,
      );
      if (failed.length === 0) return;
      api.watchFolders(onScreen);
      for (const folder of failed) void read(folder);
    });
    // Some network drives report nothing (file tree, design D7).
    function onFocus(): void {
      api.watchFolders(onScreen);
      for (const folder of onScreen) void read(folder);
      void check(collapsed);
    }
    window.addEventListener("focus", onFocus);
    return () => {
      stopListening();
      window.removeEventListener("focus", onFocus);
    };
  }, [api, isActive, onScreen, collapsed, read, check]);

  const change = useCallback(
    (next: (folders: FolderSet) => FolderSet): void => {
      const before = latest.current.folders.open;
      update((now) => withFolders(now, next(now.folders)));
      const { open } = latest.current.folders;
      if (open !== before) onOpenChange(open);
    },
    [update, onOpenChange],
  );
  const show = useCallback((path: string): void => setShown({ path }), []);
  const endShown = useCallback((): void => setShown(null), []);

  const openAt = useCallback(
    (folder: string, replacing: string | undefined): void => {
      change((set) =>
        replacing === undefined
          ? openFolder(set, folder)
          : replaceFolder(set, replacing, folder),
      );
      show(folder);
      onOpened(folder);
    },
    [change, onOpened, show],
  );
  const open = useCallback(
    (folder: string): void => openAt(folder, undefined),
    [openAt],
  );
  const pickAndOpen = useCallback(
    async (replacing?: string): Promise<void> => {
      let picked: string | null;
      try {
        picked = await api.pickFolder();
      } catch (err) {
        pushToast({ kind: "error", message: messageOf(err) });
        return;
      }
      if (picked !== null) openAt(picked, replacing);
    },
    [api, openAt, pushToast],
  );
  const close = useCallback(
    (folder: string): void => change((set) => closeFolder(set, folder)),
    [change],
  );
  const toggle = useCallback(
    (folder: string): void => change((set) => toggleFolder(set, folder)),
    [change],
  );
  const reveal = useCallback(
    (paths: readonly string[]): void => {
      change((set) => paths.reduce(expandTo, set));
      const [first] = paths;
      if (first !== undefined) show(first);
    },
    [change, show],
  );
  const noteFound = useCallback(
    (paths: readonly string[]): void => update((now) => withFound(now, paths)),
    [update],
  );
  const replaceAll = useCallback(
    (set: FolderSet): void => {
      update((now) => withFolders(now, set));
      // Also the same ones as before: the project's images have yet to go by
      // them.
      onOpenChange(set.open);
      endShown();
    },
    [update, onOpenChange, endShown],
  );

  const rows = useMemo(() => treeRows(folders, listings), [folders, listings]);
  const { open: openFolders } = folders;
  const canShow = useCallback(
    (path: string, isGone?: boolean): boolean =>
      isShown(openFolders, listings, path, isGone),
    [openFolders, listings],
  );
  return useMemo(
    () => ({
      folders,
      rows,
      canShow,
      noteFound,
      shown,
      endShown,
      open,
      pickAndOpen,
      close,
      toggle,
      reveal,
      replaceAll,
    }),
    [
      folders,
      rows,
      canShow,
      noteFound,
      shown,
      endShown,
      open,
      pickAndOpen,
      close,
      toggle,
      reveal,
      replaceAll,
    ],
  );
}

function withFolders(tree: Tree, folders: FolderSet): Tree {
  if (folders === tree.folders) return tree;
  if (folders.open === tree.folders.open) return { ...tree, folders };
  const kept = [...tree.listings].filter(([key]) => isInTree(folders, key));
  return { folders, listings: new Map(kept) };
}

/** `tree` itself when nothing is new, so that no row is drawn again. */
function withListing(tree: Tree, key: string, listing: FolderListing): Tree {
  const before = tree.listings.get(key);
  // The folder can have been closed while it was read.
  if (!isInTree(tree.folders, key) || sameValue(before, listing)) return tree;
  const next = withKnownEntries(before, listing);
  return { ...tree, listings: new Map(tree.listings).set(key, next) };
}

/** With the entries that didn't change as they were: their rows are memoized. */
function withKnownEntries(
  before: FolderListing | undefined,
  listing: FolderListing,
): FolderListing {
  if (before?.ok !== true || !listing.ok) return listing;
  const known = new Map(before.entries.map((entry) => [entry.path, entry]));
  const entries = listing.entries.map((entry) => {
    const old = known.get(entry.path);
    return old !== undefined && sameValue(old, entry) ? old : entry;
  });
  return { ok: true, entries };
}

/** `tree` itself when nothing is new. `keys` are the folders that were checked. */
function withChecked(
  tree: Tree,
  keys: readonly string[],
  missing: ReadonlySet<string>,
): Tree {
  // One that was expanded since is being read, which tells more.
  const collapsed = new Set(collapsedOpen(tree.folders).map(pathKey));
  return keys
    .filter((key) => collapsed.has(key))
    .reduce((now, key) => {
      if (missing.has(key)) {
        return withListing(now, key, { ok: false, reason: "missing" });
      }
      return isMissing(now.listings.get(key)) ? withoutListing(now, key) : now;
    }, tree);
}

/** `tree` itself when it has them all, or has read none of their folders. */
function withFound(tree: Tree, paths: readonly string[]): Tree {
  const { folders, listings } = tree;
  const lacking = paths.filter(
    (path) =>
      isTreeFile(folders.open, path) && !isShown(folders.open, listings, path),
  );
  if (lacking.length === 0) return tree;
  // Those on screen are read again when they change.
  const onScreen = new Set(foldersOnScreen(folders).map(pathKey));
  const kept = [...listings].filter(
    ([key]) =>
      onScreen.has(key) || !lacking.some((path) => isInside(key, path)),
  );
  return kept.length === listings.size
    ? tree
    : { ...tree, listings: new Map(kept) };
}

function withoutListing(tree: Tree, key: string): Tree {
  const kept = [...tree.listings].filter(([k]) => k !== key);
  return { ...tree, listings: new Map(kept) };
}

function collapsedOpen({ open, expanded }: FolderSet): string[] {
  const keys = new Set(expanded.map(pathKey));
  return open.filter((folder) => !keys.has(pathKey(folder)));
}

function isInTree({ open }: FolderSet, folder: string): boolean {
  return open.some((o) => isSameOrInside(o, folder));
}
