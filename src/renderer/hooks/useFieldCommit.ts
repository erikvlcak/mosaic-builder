import { useCallback, useEffect, useRef } from "react";

export interface FieldCommit {
  /** Mark a pending edit; (re)starts the debounce window. */
  markDirty: (this: void) => void;
  /** Flush any pending edit immediately. Safe no-op when clean. */
  flush: (this: void) => void;
}

/**
 * The whole window lost the focus, but its caret stays in `field`: the user
 * may be copying what goes there, so the edit isn't over.
 */
export function isWindowSwitch(field: EventTarget | null): boolean {
  return !document.hasFocus() && document.activeElement === field;
}

/**
 * Wraps `history.endRun` for a burst that nothing ends but a pause, such as a
 * run of arrow keys on the figure: it becomes one undo entry. A field ends its
 * entry when it is left (`useFieldVisits`).
 */
export function useFieldCommit(
  commit: () => void,
  debounceMs = 400,
): FieldCommit {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const commitRef = useRef(commit);
  commitRef.current = commit;

  const flush = useCallback(() => {
    if (timerRef.current === null) return;
    clearTimeout(timerRef.current);
    timerRef.current = null;
    commitRef.current();
  }, []);

  const markDirty = useCallback(() => {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(flush, debounceMs);
  }, [debounceMs, flush]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    };
  }, []);

  return { markDirty, flush };
}
