import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FolderListing, MosaicApi } from "../../preload/api";
import {
  foldersOnScreen,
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
import { isInFolders, pathKey } from "../model/paths";
import { sameValue } from "../model/same-value";
import type { Toast } from "./useToasts";

type FolderApi = Pick<
  MosaicApi,
  "pickFolder" | "listFolder" | "watchFolders" | "onFolderChanged"
>;

export interface DocumentFolders {
  folders: FolderSet;
  /** The tree from the top, as it is on screen. */
  rows: readonly TreeRow[];
  /** The row to scroll to and highlight; `times` grows with each one. */
  shown: { path: string; times: number } | null;
  /** Shows the folder where it is when it is in the tree already. */
  open: (this: void, folder: string) => void;
  /** Asks for a folder. It takes the place of the open folder `replacing`. */
  pickAndOpen: (this: void, replacing?: string) => Promise<void>;
  close: (this: void, folder: string) => void;
  toggle: (this: void, folder: string) => void;
  /** Expands the way to a file of an open folder and shows its row. */
  reveal: (this: void, path: string) => void;
  /** For a project that was loaded. */
  replaceAll: (this: void, folders: FolderSet) => void;
}

/** In one state, so that a folder and its listing are dropped together. */
interface Tree {
  folders: FolderSet;
  /** By `pathKey`. Also of collapsed folders: they expand without a flicker. */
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
  const read = useCallback(
    async (folder: string): Promise<void> => {
      reads.current += 1;
      const number = reads.current;
      const listing = await api.listFolder(folder);
      const key = pathKey(folder);
      if (number < (landed.current.get(key) ?? 0)) return;
      landed.current.set(key, number);
      setTree((tree) => withListing(tree, key, listing));
    },
    [api],
  );

  const onScreen = useMemo(() => foldersOnScreen(folders), [folders]);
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

    const stopListening = api.onFolderChanged((changed) => {
      if (followed.current.has(pathKey(changed))) void read(changed);
    });
    // Some network drives report nothing (file tree, design D7).
    function onFocus(): void {
      api.watchFolders(onScreen);
      for (const folder of onScreen) void read(folder);
    }
    window.addEventListener("focus", onFocus);
    return () => {
      stopListening();
      window.removeEventListener("focus", onFocus);
    };
  }, [api, isActive, onScreen, read]);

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
      change((set) => expandTo(set, path));
      show(path);
    },
    [change, show],
  );
  const replaceAll = useCallback(
    (set: FolderSet): void => {
      change(() => set);
      setShown(null);
    },
    [change],
  );

  const rows = useMemo(() => treeRows(folders, listings), [folders, listings]);
  return useMemo(
    () => ({
      folders,
      rows,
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

function isInTree({ open }: FolderSet, folder: string): boolean {
  return (
    isInFolders(open, folder) ||
    open.some((o) => pathKey(o) === pathKey(folder))
  );
}
