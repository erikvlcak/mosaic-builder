import { useEffect, useMemo, useSyncExternalStore } from "react";
import type {
  Preview,
  PreviewSize,
  PreviewSource,
  PreviewStore,
} from "../image/preview-store";

/**
 * Wants the preview while mounted. Pass null for a row that is out of view: it
 * then waits for nothing, and as the store keeps the picture, the row has it
 * again in the render that brings its source back.
 */
export function usePreview(
  store: PreviewStore,
  source: PreviewSource | null,
  size: PreviewSize,
): Preview | null {
  const { path, mime, stamp } = source ?? {};
  const bytes = stamp?.bytes;
  const mtimeMs = stamp?.mtimeMs;
  const sample = stamp?.sample;
  // Built from the values, because a row makes a new source on every render.
  const wanted = useMemo<PreviewSource | null>(() => {
    if (path === undefined || mime === undefined) return null;
    if (bytes === undefined || mtimeMs === undefined) return { path, mime };
    const same = sample === undefined ? {} : { sample };
    return { path, mime, stamp: { bytes, mtimeMs, ...same } };
  }, [path, mime, bytes, mtimeMs, sample]);

  useEffect(() => {
    if (wanted !== null) return store.want(wanted, size);
  }, [store, wanted, size]);

  return useSyncExternalStore(store.subscribe, () =>
    wanted === null ? null : store.get(wanted, size),
  );
}
