import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MosaicApi, RecentFolder } from "../../preload/api";
import { NO_FOLDERS, type FolderSet } from "../model/folders";
import { sameValue } from "../model/same-value";
import {
  readLastOpen,
  readRecent,
  withRecent,
  writeLastOpen,
  writeRecent,
} from "./folder-storage";

export type FolderMemoryApi = Pick<MosaicApi, "syncRecentFolders">;

/** What the window remembers of folders, for all tabs and the next start. */
export interface FolderMemory {
  /** Newest first, without those that are gone now (file tree, design D10). */
  recent: readonly RecentFolder[];
  /** For a folder the user opened, not one that came with a project. */
  noteOpened: (this: void, folder: string) => void;
  /** The folders of the document the user is in (file tree, design D11). */
  noteOpenSet: (this: void, folders: FolderSet) => void;
  /** Those of the last document that had some. */
  lastOpen: (this: void) => FolderSet;
  clearRecent: (this: void) => void;
}

export function useFolderMemory(api: FolderMemoryApi): FolderMemory {
  const [stored, setStored] = useState(readRecent);
  const [recent, setRecent] = useState<readonly RecentFolder[]>([]);

  useEffect(() => {
    writeRecent(stored);
    let newest = 0;
    async function sync(): Promise<void> {
      newest += 1;
      const number = newest;
      const found = await api.syncRecentFolders([...stored]);
      // A drive that wakes up can hold an older answer back.
      if (number !== newest) return;
      setRecent((now) => (sameValue(now, found) ? now : found));
    }
    function onFocus(): void {
      void sync();
    }
    void sync();
    // Folders are deleted, and drives plugged in, while the user is elsewhere.
    window.addEventListener("focus", onFocus);
    return () => {
      newest = -1;
      window.removeEventListener("focus", onFocus);
    };
  }, [api, stored]);

  const noteOpened = useCallback(
    (folder: string): void => setStored((all) => withRecent(all, folder)),
    [],
  );
  const clearRecent = useCallback((): void => setStored([]), []);

  const last = useRef<FolderSet | null>(null);
  const lastOpen = useCallback(
    (): FolderSet => (last.current ??= readLastOpen() ?? NO_FOLDERS),
    [],
  );
  const noteOpenSet = useCallback((folders: FolderSet): void => {
    if (folders.open.length === 0) return;
    last.current = folders;
    writeLastOpen(folders);
  }, []);

  return useMemo(
    () => ({ recent, noteOpened, noteOpenSet, lastOpen, clearRecent }),
    [recent, noteOpened, noteOpenSet, lastOpen, clearRecent],
  );
}
