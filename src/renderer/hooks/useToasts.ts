import { useCallback, useEffect, useRef, useState } from "react";

/** A warning is something to check, in work that isn't lost. */
export type ToastKind = "error" | "warning" | "info" | "success";

export interface Toast {
  id: string;
  kind: ToastKind;
  message: string;
}

export interface UseToasts {
  toasts: ReadonlyArray<Toast>;
  /** The same words are never there twice: they move to the end. */
  push: (this: void, t: Omit<Toast, "id">) => string;
  dismiss: (this: void, id: string) => void;
  /** While on, no message goes by itself. After it each has its time again. */
  hold: (this: void, on: boolean) => void;
}

/**
 * Cap the visible tray, so that a burst doesn't fill the window. The oldest go
 * first, but never one that stays until it is dismissed.
 */
export const MAX_TOASTS = 5;

/** Errors and warnings stay: there may be no second chance to read them. */
function stays({ kind }: Toast): boolean {
  return kind === "error" || kind === "warning";
}

let counter = 0;
function newId(): string {
  counter += 1;
  return `t${counter}-${Date.now()}`;
}

export function useToasts(ttlMs = 5000): UseToasts {
  const [toasts, setToasts] = useState<readonly Toast[]>([]);
  // The newest, which the last render can be behind.
  const latest = useRef(toasts);
  const held = useRef(false);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const show = useCallback((next: readonly Toast[]): void => {
    latest.current = next;
    setToasts(next);
  }, []);

  const stopTimer = useCallback((id: string): void => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
  }, []);

  const dismiss = useCallback(
    (id: string): void => {
      stopTimer(id);
      show(latest.current.filter((t) => t.id !== id));
    },
    [show, stopTimer],
  );

  const startTimer = useCallback(
    (t: Toast): void => {
      stopTimer(t.id);
      if (stays(t) || held.current) return;
      timers.current.set(
        t.id,
        setTimeout(() => dismiss(t.id), ttlMs),
      );
    },
    [dismiss, stopTimer, ttlMs],
  );

  const push = useCallback(
    (t: Omit<Toast, "id">): string => {
      const same = latest.current.find(
        (x) => x.kind === t.kind && x.message === t.message,
      );
      const toast = same ?? { id: newId(), ...t };
      const others = latest.current.filter((x) => x !== same);
      const tooMany = Math.max(0, others.length + 1 - MAX_TOASTS);
      const evicted = others.filter((x) => !stays(x)).slice(0, tooMany);
      for (const { id } of evicted) stopTimer(id);
      show([...others.filter((x) => !evicted.includes(x)), toast]);
      startTimer(toast);
      return toast.id;
    },
    [show, startTimer, stopTimer],
  );

  const hold = useCallback(
    (on: boolean): void => {
      held.current = on;
      for (const t of latest.current) {
        if (on) stopTimer(t.id);
        else startTimer(t);
      }
    },
    [startTimer, stopTimer],
  );

  useEffect(() => {
    const running = timers.current;
    return () => {
      for (const t of running.values()) clearTimeout(t);
      running.clear();
    };
  }, []);

  return { toasts, push, dismiss, hold };
}
