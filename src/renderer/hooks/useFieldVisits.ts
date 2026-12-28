import {
  useMemo,
  useRef,
  type FocusEventHandler,
  type RefCallback,
} from "react";
import { isWindowSwitch } from "./useFieldCommit";

/**
 * Ends an undo step with each visit to a field, however long it takes (one
 * place for settings, design D21). For an element around fields that change the
 * figure with every key. What is complete at once, such as a toggle, is for its
 * own handler to commit.
 */
export function useFieldVisits(commit: () => void): {
  onBlur: FocusEventHandler;
  ref: RefCallback<HTMLElement>;
} {
  const latest = useRef(commit);
  latest.current = commit;
  return useMemo(() => {
    // The color picker is closed while its field keeps the focus. React swallows
    // the `change` that says so. The arrows of a number field send one with
    // every step, which ends nothing.
    function onChange({ target }: Event): void {
      const isPicker =
        target instanceof HTMLInputElement && target.type === "color";
      if (isPicker) latest.current();
    }
    return {
      onBlur: (e) => {
        if (!isWindowSwitch(e.target)) latest.current();
      },
      ref: (el) => el?.addEventListener("change", onChange),
    };
  }, []);
}
