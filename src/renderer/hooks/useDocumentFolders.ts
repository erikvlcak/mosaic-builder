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
import { isInFolders, isInside, isTreeFile, pathKey } from "../model/paths";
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
  /** Whether the tree has the file, as far as its folders have been read. */
  canShow: (this: void, path: string) => boolean;
  /**
   * For files that were just read. The listing of a collapsed folder can be
   * older than they are, and says nothing about them any more.
   */
  noteFound: (this: void, paths: readonly string[]) => void;
  /** The row to scroll to and highlight; `times` grows with each one. */
  shown: { path: string; times: number } | null;
  /** Shows the folder where it is when it is in the tree already. */
  open: (this: void, folder: string) => void;
  /** Asks for a folder. It takes the place of the open folder `replacing`. */
  pickAndOpen: (this: void, replacing?: string) => Promise<void>;
  close: (this: void, folder: string) => void;
  toggle: (this: void, folder: string) => void;
  /** Shows the row of a file, and expands the way to it in the tree. */
  reveal: (this: void, path: string) => void;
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
}: {
  api: FolderApi;
  initial: FolderSet;
  isActive: boolean;
  pushToast: (t: Omit<Toast, "id">) => void;
  /** Whichever way the user opened it, also when it was in the tree already. */
  onOpened: (folder: string) => void;
}): DocumentFolders {
  const [{ folders, listings }, setTree] = useState<Tree>({
    folders: initial,
    listings: new Map(),
  });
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
      setTree((tree) => withListing(tree, key, listing));
    },
    [api, isNewest],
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
      setTree((tree) => withChecked(tree, keys, missing));
    },
    [api, isNewest],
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
      if (followed.current.has(pathKey(changed))) void read(changed);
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
    (next: (folders: FolderSet) => FolderSet): void =>
      setTree((tree) => withFolders(tree, next(tree.folders))),
    [],
  );
  // Not counted from `shown`, which `replaceAll` empties: the tree would take
  // the next one for one that it has scrolled to already.
  const timesShown = useRef(0);
  const show = useCallback((path: string): void => {
    timesShown.current += 1;
    setShown({ path, times: timesShown.current });
  }, []);

  const open = useCallback(
    (folder: string): void => {
      change((set) => openFolder(set, folder));
      show(folder);
      onOpened(folder);
    },
    [change, onOpened, show],
  );
  const pickAndOpen = useCallback(
    async (replacing?: string): Promise<void> => {
      let picked: string | null;
      try {
        picked = await api.pickFolder();
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        pushToast({ kind: "error", message });
        return;
      }
      if (picked === null) return;
      const folder = picked;
      if (replacing === undefined) {
        open(folder);
        return;
      }
      change((set) => replaceFolder(set, replacing, folder));
      show(folder);
      onOpened(folder);
    },
    [api, change, onOpened, open, pushToast, show],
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
    (path: string): void => {
      // One in a hidden folder has no row, and its folder would be read and
      // saved with the project all the same.
      change((set) => (isTreeFile(set.open, path) ? expandTo(set, path) : set));
      show(path);
    },
    [change, show],
  );
  const noteFound = useCallback(
    (paths: readonly string[]): void =>
      setTree((tree) => withFound(tree, paths)),
    [],
  );
  const replaceAll = useCallback(
    (set: FolderSet): void => {
      change(() => set);
      setShown(null);
    },
    [change],
  );

  const rows = useMemo(() => treeRows(folders, listings), [folders, listings]);
  const { open: openFolders } = folders;
  const canShow = useMemo(() => {
    // Asked about every image on each move of a drag, and a folder can have
    // thousands of files.
    const known = new Map<string, boolean>();
    return (path: string): boolean => {
      const answer = known.get(path) ?? isShown(openFolders, listings, path);
      known.set(path, answer);
      return answer;
    };
  }, [openFolders, listings]);
  return useMemo(
    () => ({
      folders,
      rows,
      canShow,
      noteFound,
      shown,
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
  if (
    // Closed while it was read.
    !isInTree(tree.folders, key) ||
    sameValue(tree.listings.get(key), listing)
  ) {
    return tree;
  }
  return { ...tree, listings: new Map(tree.listings).set(key, listing) };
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
  return (
    isInFolders(open, folder) ||
    open.some((o) => pathKey(o) === pathKey(folder))
  );
}
