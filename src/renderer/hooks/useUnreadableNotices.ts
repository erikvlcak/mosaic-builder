import { useEffect, useRef } from "react";
import { oneMessage } from "../image/picked-files";
import type { WorkingCopySnapshot } from "../image/working-copy-store";
import type { ImagePoolItem } from "../model/pool";
import type { Toast } from "./useToasts";

const NONE: ReadonlyMap<string, string> = new Map();

/**
 * Says why images can't be read, because their panels only say that. It waits
 * until all are loaded, for one toast instead of many, and doesn't repeat a
 * reason that the next try finds again.
 */
export function useUnreadableNotices({
  pool,
  reasons,
  progress,
  pushToast,
}: Pick<WorkingCopySnapshot, "reasons" | "progress"> & {
  pool: readonly ImagePoolItem[];
  pushToast: (t: Omit<Toast, "id">) => void;
}): void {
  const toldRef = useRef(NONE);
  useEffect(() => {
    if (progress !== null) return;
    const told = toldRef.current;
    toldRef.current = reasons;
    const sentences = pool.flatMap(({ id, filename }) => {
      const reason = reasons.get(id);
      return reason === undefined || reason === told.get(id)
        ? []
        : [`${filename} can't be shown: ${reason}.`];
    });
    if (sentences.length === 0) return;
    pushToast({ kind: "error", message: oneMessage(sentences) });
  }, [pool, reasons, progress, pushToast]);
}
