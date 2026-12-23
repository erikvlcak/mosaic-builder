import { useEffect, useState, useSyncExternalStore } from "react";
import { loadCopy } from "../image/load-copy";
import {
  createWorkingCopyStore,
  type WorkingCopySnapshot,
} from "../image/working-copy-store";
import type { ImagePoolItem } from "../model/pool";

/**
 * One document's pictures. They follow `pool`, so whatever changes the pool
 * never handles a bitmap itself (large images, design D19).
 */
export function useWorkingCopies(
  pool: readonly ImagePoolItem[],
): WorkingCopySnapshot & { reload: (imageIds: readonly string[]) => void } {
  const [store] = useState(() => createWorkingCopyStore(loadCopy));
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  useEffect(() => {
    store.sync(pool);
  }, [store, pool]);
  useEffect(() => store.dispose, [store]);
  return { ...snapshot, reload: store.reload };
}
