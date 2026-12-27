import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { loadCopy } from "../image/load-copy";
import {
  createWorkingCopyStore,
  type WorkingCopySnapshot,
  type WorkingCopyStore,
} from "../image/working-copy-store";
import type { OriginalFile } from "../model/original-file";
import type { ImagePoolItem } from "../model/pool";

/**
 * One document's pictures. They follow `pool`, so whatever changes the pool
 * never handles a bitmap itself (large images, design D19). `onRead` gets what
 * each file held when its picture was made.
 */
export function useWorkingCopies(
  pool: readonly ImagePoolItem[],
  onRead?: (file: OriginalFile) => void,
): WorkingCopySnapshot & Pick<WorkingCopyStore, "reload" | "retryFailed"> {
  const onReadRef = useRef(onRead);
  onReadRef.current = onRead;
  const [store] = useState(() =>
    createWorkingCopyStore(loadCopy, (file) => onReadRef.current?.(file)),
  );
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  useEffect(() => {
    store.sync(pool);
  }, [store, pool]);
  useEffect(() => store.dispose, [store]);
  return {
    ...snapshot,
    reload: store.reload,
    retryFailed: store.retryFailed,
  };
}
