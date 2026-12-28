import { useCallback, useRef, useState } from "react";
import {
  emptyHistory,
  pushHistory,
  undoHistory,
  redoHistory,
  type History,
} from "./history";
import {
  figureReducer,
  refreshFiles as refresh,
  withoutUnplaced,
  type FigureAction,
} from "../model/figure-actions";
import type { Annotation } from "../model/annotations";
import { type FigureState } from "../model/figure-state";
import type { OriginalFile } from "../model/original-file";
import { sameValue } from "../model/same-value";

/**
 * Action types whose dispatches do NOT push a history snapshot. They mutate
 * state but are coalesced into the next non-transient commit — typically
 * `pointerup` on a pan/zoom drag emits a `commit()` afterwards. Keep this
 * list small; anything missing here records every interim state.
 */
export const TRANSIENT_ACTIONS: ReadonlySet<FigureAction["type"]> = new Set([
  "SET_PANEL_TRANSFORM",
  "UPDATE_ANNOTATION",
  "SET_GLOBAL_STYLE",
  "SET_TRACK_WEIGHT",
  "RESIZE_PANEL_FREEFORM",
  "SET_GUTTER_PX",
  "SET_GUTTER_COLOR",
  "SET_OWN_STYLE",
  "SCALE_SIZES",
  "SET_LETTER_TEXT",
  "BULK_UPDATE_ANNOS",
]);

interface HistoryControls {
  undo: (this: void) => void;
  /** Drops what is uncommitted. Undo and Redo keep their steps. */
  revert: (this: void) => void;
  redo: (this: void) => void;
  /**
   * Push the *current* state onto the undo stack. Call this on
   * `pointerup` after a drag-driven sequence of transient dispatches.
   * No-ops if the current state holds the same values as the last commit.
   * Gives the state it leaves, which a save writes.
   */
  commit: (this: void) => FigureState;
  /**
   * `commit` for what a pause ends, such as a run of arrow keys. A visit to
   * Figure settings can have begun since: the run is a step already, and the
   * visit goes on.
   */
  endRun: (this: void) => void;
  /**
   * The state to write into a file while the user may still be typing: without
   * a label that has no words at the moment, which stays in the figure for the
   * words to come.
   */
  forFile: (this: void) => FigureState;
  /** What `forFile` would give, but the edit stays open. */
  finished: (this: void) => FigureState;
  /**
   * For what arrives while something is being edited, such as a file that took
   * long to read. It becomes a step below the open edit, which goes on.
   */
  insert: (this: void, action: FigureAction) => void;
  /** The newest state, which the last render can be behind. */
  current: (this: void) => FigureState;
  /**
   * The folders of the document's file tree. From then on, their files are in
   * the project only while a panel shows them (file tree, design D13). Never an
   * undo step (D12), and Undo brings back none that this takes out.
   */
  setOpenFolders: (this: void, open: readonly string[]) => void;
  /**
   * Tells the images of these files what the files hold now, in every state:
   * neither Undo nor Redo can bring back what is no longer on the disk (scale
   * of a picture, rule 6). Gives `saved` like that too, the very object where
   * the document has it, so that a figure without changes still has none.
   */
  refreshFiles: (
    this: void,
    files: readonly OriginalFile[],
    saved: FigureState,
  ) => FigureState;
  canUndo: boolean;
  canRedo: boolean;
}

interface Combined {
  state: FigureState;
  history: History<FigureState>;
  /**
   * State at the moment of the last history push (or initial mount).
   * Used by `commit()` to decide whether the current state has diverged.
   */
  lastCommitted: FigureState;
  /**
   * Whether the open edit is a visit to Figure settings. The values can't tell:
   * a width can pass the one it began with. Says nothing while no edit is open.
   */
  isVisit?: boolean;
  /** Here, so that a dispatch right after `setOpenFolders` goes by them. */
  openFolders: readonly string[];
}

type CombinedAction =
  | { kind: "dispatch"; action: FigureAction }
  | { kind: "insert"; action: FigureAction }
  | { kind: "undo" }
  | { kind: "revert" }
  | { kind: "redo" }
  /** In a pause, the typing goes on: a label without words waits for new ones. */
  | { kind: "commit"; isPause?: boolean }
  | { kind: "endRun" }
  | { kind: "openFolders"; open: readonly string[] }
  | { kind: "everyState"; change: (s: FigureState) => FigureState };

/**
 * `state` without the labels that lost their words since `before`: nobody
 * could see or click them. Older ones came with a file and stay.
 */
function withoutEmptied(before: FigureState, state: FigureState): FigureState {
  if (state.annotations === before.annotations) return state;
  const known = emptiedOf.get(state);
  if (known?.before === before) return known.finished;
  const isBlank = (a: Annotation): boolean =>
    a.kind === "text" && a.text.trim() === "";
  const hadWords = new Set(
    before.annotations.filter((a) => !isBlank(a)).map((a) => a.id),
  );
  const annotations = state.annotations.filter(
    (a) => !(isBlank(a) && hadWords.has(a.id)),
  );
  if (annotations.length === state.annotations.length) return state;
  const finished = { ...state, annotations };
  emptiedOf.set(state, { before, finished });
  return finished;
}

/**
 * One result for one state: "unsaved changes" compares references, and a file
 * can be written before the label's field is left.
 */
const emptiedOf = new WeakMap<
  FigureState,
  { before: FigureState; finished: FigureState }
>();

/**
 * `c` with its uncommitted changes made into one undo step. An edit that ends
 * where it began is no step: retyping a size of 12 goes by way of 1.
 */
function sealed(c: Combined): Combined {
  if (c.state === c.lastCommitted) return c;
  if (sameValue(c.state, c.lastCommitted)) {
    return { ...c, state: c.lastCommitted };
  }
  const state = withoutEmptied(c.lastCommitted, c.state);
  const history = pushHistory(c.history, c.lastCommitted, state);
  return { ...c, state, history, lastCommitted: state };
}

/** Whether it is a change of Figure settings, which can also move labels. */
function isFigureWide(before: FigureState, after: FigureState): boolean {
  return (
    before.globalStyle !== after.globalStyle ||
    before.gutterPx !== after.gutterPx ||
    before.gutterColor !== after.gutterColor
  );
}

function combinedReducer(c: Combined, ca: CombinedAction): Combined {
  switch (ca.kind) {
    case "dispatch": {
      const next = figureReducer(c.state, ca.action, c.openFolders);
      if (next === c.state) return c;
      // RESET_TO_STATE (project load) clears history wholesale.
      if (ca.action.type === "RESET_TO_STATE") {
        return {
          ...c,
          state: next,
          history: emptyHistory(),
          lastCommitted: next,
        };
      }
      if (TRANSIENT_ACTIONS.has(ca.action.type)) {
        // An arrow key, the wheel or a drag can come while a field of Figure
        // settings has the caret, and must not go into the step of its visit.
        const isVisit = isFigureWide(c.state, next);
        const isOther =
          c.state !== c.lastCommitted && (c.isVisit ?? false) !== isVisit;
        if (isOther) {
          const base = sealed(c);
          return {
            ...base,
            state: figureReducer(base.state, ca.action, c.openFolders),
            isVisit,
          };
        }
        // Apply but don't push.
        return { ...c, state: next, isVisit };
      }
      // It takes back what was being edited: nothing has happened.
      if (sameValue(next, c.lastCommitted))
        return sealed({ ...c, state: next });
      // Or else that edit is a step of its own, so one Undo doesn't take back
      // both.
      const base = sealed(c);
      const state = figureReducer(base.state, ca.action, c.openFolders);
      return sealed({ ...base, state });
    }
    case "insert": {
      const below = figureReducer(c.lastCommitted, ca.action, c.openFolders);
      if (c.state === c.lastCommitted) {
        return below === c.state ? c : sealed({ ...c, state: below });
      }
      const state = figureReducer(c.state, ca.action, c.openFolders);
      if (below === c.lastCommitted)
        return state === c.state ? c : { ...c, state };
      const history = pushHistory(c.history, c.lastCommitted, below);
      return { ...c, state, history, lastCommitted: below };
    }
    case "commit":
      if (ca.isPause && withoutEmptied(c.lastCommitted, c.state) !== c.state) {
        return c;
      }
      return sealed(c);
    case "endRun":
      return c.isVisit ? c : sealed(c);
    case "revert":
      return c.state === c.lastCommitted ? c : { ...c, state: c.lastCommitted };
    case "undo": {
      // First flush any uncommitted transient changes so undo affects them too.
      const base = sealed(c);
      const u = undoHistory(base.history, base.state);
      if (u === null) return base;
      return {
        ...base,
        state: u.next,
        history: u.history,
        lastCommitted: u.next,
      };
    }
    case "redo": {
      // Symmetric with undo: flush any uncommitted transient changes first so
      // they seal into their own step instead of being carried onto `past` as
      // if committed. Flushing clears `future` (pushHistory), which correctly
      // makes redo a no-op here — new edits after an undo fork the timeline and
      // invalidate the redo stack.
      const base = sealed(c);
      const r = redoHistory(base.history, base.state);
      if (r === null) return base;
      return {
        ...base,
        state: r.next,
        history: r.history,
        lastCommitted: r.next,
      };
    }
    case "everyState": {
      const { change } = ca;
      return {
        ...c,
        state: change(c.state),
        history: {
          past: c.history.past.map(change),
          future: c.history.future.map(change),
        },
        lastCommitted: change(c.lastCommitted),
      };
    }
    case "openFolders": {
      const keep = (s: FigureState): FigureState => withoutUnplaced(s, ca.open);
      const past = c.history.past.map(keep);
      const lastCommitted = keep(c.lastCommitted);
      const future = c.history.future.map(keep);
      return {
        ...c,
        // One object while nothing is uncommitted: `sealed` compares the two.
        state: c.state === c.lastCommitted ? lastCommitted : keep(c.state),
        // A step that only added such images now does nothing, and goes too.
        history: {
          past: past.filter(
            (s, i) => !sameValue(s, past[i + 1] ?? lastCommitted),
          ),
          future: future.filter(
            (s, i) => !sameValue(s, future[i - 1] ?? lastCommitted),
          ),
        },
        lastCommitted,
        openFolders: ca.open,
      };
    }
  }
}

export type { Combined, CombinedAction };
export { combinedReducer };

export function useHistoryReducer(
  initial: FigureState,
  openFolders: readonly string[] = [],
): [FigureState, (a: FigureAction) => void, HistoryControls] {
  const [combined, setCombined] = useState<Combined>({
    state: initial,
    history: emptyHistory(),
    lastCommitted: initial,
    openFolders,
  });
  // Not `useReducer`, which may reduce only in the next render: `commit` has to
  // give the very object that will be shown, because "unsaved changes" compares
  // references.
  const latestRef = useRef(combined);
  const dispatchCombined = useCallback((ca: CombinedAction): FigureState => {
    latestRef.current = combinedReducer(latestRef.current, ca);
    setCombined(latestRef.current);
    return latestRef.current.state;
  }, []);

  const dispatch = useCallback(
    (a: FigureAction): void => {
      dispatchCombined({ kind: "dispatch", action: a });
    },
    [dispatchCombined],
  );
  const undo = useCallback((): void => {
    dispatchCombined({ kind: "undo" });
  }, [dispatchCombined]);
  const revert = useCallback((): void => {
    dispatchCombined({ kind: "revert" });
  }, [dispatchCombined]);
  const redo = useCallback((): void => {
    dispatchCombined({ kind: "redo" });
  }, [dispatchCombined]);
  const commit = useCallback(
    () => dispatchCombined({ kind: "commit" }),
    [dispatchCombined],
  );
  const endRun = useCallback((): void => {
    dispatchCombined({ kind: "endRun" });
  }, [dispatchCombined]);
  const current = useCallback(() => latestRef.current.state, []);
  const finished = useCallback((): FigureState => {
    const { lastCommitted, state } = latestRef.current;
    return withoutEmptied(lastCommitted, state);
  }, []);
  const forFile = useCallback((): FigureState => {
    dispatchCombined({ kind: "commit", isPause: true });
    return finished();
  }, [dispatchCombined, finished]);
  const insert = useCallback(
    (action: FigureAction): void => {
      dispatchCombined({ kind: "insert", action });
    },
    [dispatchCombined],
  );
  const setOpenFolders = useCallback(
    (open: readonly string[]): void => {
      dispatchCombined({ kind: "openFolders", open });
    },
    [dispatchCombined],
  );

  const refreshFiles = useCallback(
    (files: readonly OriginalFile[], saved: FigureState): FigureState => {
      const { openFolders: open } = latestRef.current;
      const done = new Map<FigureState, FigureState>();
      // One object stays one object: `sealed` and "unsaved changes" compare
      // them, and states share their images.
      const change = (s: FigureState): FigureState => {
        const next = done.get(s) ?? figureReducer(s, refresh(files), open);
        done.set(s, next);
        return next;
      };
      dispatchCombined({ kind: "everyState", change });
      return change(saved);
    },
    [dispatchCombined],
  );

  // Avoid stale-closure consumers reading canUndo/canRedo via refs.
  const ctrlRef = useRef<HistoryControls | null>(null);
  ctrlRef.current = {
    undo,
    revert,
    redo,
    commit,
    endRun,
    forFile,
    finished,
    insert,
    current,
    setOpenFolders,
    refreshFiles,
    canUndo:
      combined.history.past.length > 0 ||
      combined.state !== combined.lastCommitted,
    canRedo: combined.history.future.length > 0,
  };

  return [combined.state, dispatch, ctrlRef.current];
}
