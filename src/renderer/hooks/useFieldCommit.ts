import { useCallback, useEffect, useRef } from "react";

export interface FieldCommit {
  /** Mark a pending edit; (re)starts the debounce window. */
  markDirty: (this: void) => void;
  /**
   * Flush any pending edit immediately. Safe no-op when clean. As an `onBlur`
   * it gets the event, and a switch to another app is then only a pause.
   */
  flush: (this: void, blur?: { target: EventTarget }) => void;
}

/**
 * The whole window lost the focus, but its caret stays in `field`: the user
 * may be copying what goes there, so the edit isn't over.
 */
export function isWindowSwitch(field: EventTarget | null): boolean {
  return !document.hasFocus() && document.activeElement === field;
}

/**
 * Wraps `history.commit` so that a burst of field edits collapses into one
 * undo entry. Call `markDirty()` on every change; call `flush()` from
 * `onBlur`/Escape so a quick blur commits without waiting for the timer.
 * `commitPause` is for a pause in the typing, with the caret still in the field.
 */
export function useFieldCommit(
  commit: () => void,
  debounceMs = 400,
  commitPause = commit,
): FieldCommit {
  const dirtyRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const commitRef = useRef(commit);
  commitRef.current = commit;
  const commitPauseRef = useRef(commitPause);
  commitPauseRef.current = commitPause;

  const flush = useCallback((blur?: { target: EventTarget }) => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (!dirtyRef.current) return;
    if (blur !== undefined && isWindowSwitch(blur.target)) {
      // Still dirty, for when the field is left.
      commitPauseRef.current();
      return;
    }
    dirtyRef.current = false;
    commitRef.current();
  }, []);

  const markDirty = useCallback(() => {
    dirtyRef.current = true;
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      // Still dirty: `flush()` seals what a pause may leave open.
      if (dirtyRef.current) commitPauseRef.current();
    }, debounceMs);
  }, [debounceMs]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    };
  }, []);

  return { markDirty, flush };
}
