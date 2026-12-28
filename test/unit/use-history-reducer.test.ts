// @vitest-environment jsdom
import { StrictMode } from "react";
import { describe, it, expect } from "vitest";
import { renderHook, act } from "@testing-library/react";
import {
  combinedReducer,
  useHistoryReducer,
  type Combined,
} from "../../src/renderer/state/use-history-reducer";
import {
  __resetPanelIdsForTests,
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import {
  figureReducer,
  setGutterPx,
  setOuterGutter,
  setPanelTransform,
  setGlobalStyle,
  addAnnotation,
  addAnnotations,
  updateAnnotation,
  setTrackWeightAction,
  resizePanelFreeformAction,
  importImages,
  mergeCells,
  placeImages,
  resizeGrid,
  setImageCalibration,
  unplacePanel,
  type FigureAction,
} from "../../src/renderer/model/figure-actions";
import type { OriginalFile } from "../../src/renderer/model/original-file";
import { TRANSIENT_ACTIONS } from "../../src/renderer/state/use-history-reducer";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import { DEFAULT_GLOBAL_STYLE } from "../../src/renderer/model/global-style";
import type { TextAnnotation } from "../../src/renderer/model/annotations";
import { image, placeIntoPanel } from "../helpers/figures";

function startCombined(): Combined {
  const s = initialFigureState();
  return {
    state: s,
    history: { past: [], future: [] },
    lastCommitted: s,
    openFolders: [],
  };
}

describe("useHistoryReducer — commit", () => {
  it("gives the very state it leaves, also for a change made just before", () => {
    const { result } = renderHook(
      () => useHistoryReducer(initialFigureState()),
      // The app runs in it, and it renders and reduces twice.
      { wrapper: StrictMode },
    );
    let left: FigureState | undefined;
    act(() => {
      const [, dispatch, history] = result.current;
      dispatch(setGutterPx(30));
      left = history.commit();
    });
    expect(left?.gutterPx).toBe(30);
    expect(result.current[0]).toBe(left);
  });
});

describe("combinedReducer — a label without words", () => {
  const label = (id: string, text: string): TextAnnotation => ({
    id,
    kind: "text",
    z: 1,
    x: 0,
    y: 0,
    text,
  });
  // "old" comes from a file that has it like this.
  function emptied(): Combined {
    const s = {
      ...initialFigureState(),
      annotations: [label("t1", "hello"), label("old", "")],
    };
    const c = { ...startCombined(), state: s, lastCommitted: s };
    const action = updateAnnotation("t1", { text: "" });
    return combinedReducer(c, { kind: "dispatch", action });
  }
  const ids = (c: Combined) => c.state.annotations.map((a) => a.id);

  it("goes with the step that emptied it; an older one stays", () => {
    const c = combinedReducer(emptied(), { kind: "commit" });
    expect(ids(c)).toEqual(["old"]);
    expect(c.history.past).toHaveLength(1);
  });

  it("goes when a command follows at once", () => {
    const action = setOuterGutter(false);
    const c = combinedReducer(emptied(), { kind: "dispatch", action });
    expect(ids(c)).toEqual(["old"]);
  });
});

describe("combinedReducer — an edit that ends where it began", () => {
  it("is no step when only the last digit of a number differs", () => {
    const s = { ...initialFigureState(), gutterPx: 0.3 };
    const c = combinedReducer(
      {
        state: { ...s, gutterPx: 0.1 + 0.2 },
        history: { past: [], future: [] },
        lastCommitted: s,
        openFolders: [],
      },
      { kind: "commit" },
    );
    expect(c.history.past).toHaveLength(0);
    expect(c.state).toBe(s);
  });

  it("is no step when an ordinary action ends it, and Redo stays", () => {
    const s = initialFigureState();
    const undone = { ...s, gutterPx: 30 };
    const start: Combined = {
      state: s,
      history: { past: [], future: [undone] },
      lastCommitted: s,
      openFolders: [],
    };
    // Straight into the state, as an open edit is.
    const open = { ...start, state: { ...s, outerGutter: !s.outerGutter } };
    const c = combinedReducer(open, {
      kind: "dispatch",
      action: setOuterGutter(s.outerGutter),
    });
    expect(c).toEqual(start);
    expect(c.state).toBe(s);
  });
});

describe("combinedReducer — a command right after an open edit", () => {
  it("is a step of its own", () => {
    const start = startCombined();
    const run = (c: Combined, action: FigureAction): Combined =>
      combinedReducer(c, { kind: "dispatch", action });
    const edited = run(start, setGutterPx(30));
    const both = run(edited, setOuterGutter(!start.state.outerGutter));

    const once = combinedReducer(both, { kind: "undo" });
    expect(once.state).toEqual(edited.state);
    const twice = combinedReducer(once, { kind: "undo" });
    expect(twice.state).toEqual(start.state);
  });
});

describe("combinedReducer — a visit to Figure settings back at its first value", () => {
  const run = (c: Combined, action: FigureAction): Combined =>
    combinedReducer(c, { kind: "dispatch", action });
  const text: TextAnnotation = {
    id: "t1",
    kind: "text",
    z: 1,
    x: 600,
    y: 450,
    text: "hello",
  };

  /** The width is what it was, but the picture at its limit has moved. */
  function visited(): Combined {
    const blank = initialFigureState();
    const { id } = blank.panels[0]!;
    const pool = [{ ...image("wide"), width: 2000, height: 900 }];
    const start = [
      placeIntoPanel("wide", id),
      setPanelTransform(id, { ...DEFAULT_TRANSFORM, panY: 9999 }),
      addAnnotation(text),
    ].reduce((s, a) => figureReducer(s, a), { ...blank, pool });
    const c = { ...startCombined(), state: start, lastCommitted: start };
    const { gutterPx } = start;
    const back = run(run(c, setGutterPx(gutterPx + 1)), setGutterPx(gutterPx));
    expect(back.state.gutterPx).toBe(gutterPx);
    expect(back.state.panels).not.toEqual(start.panels);
    expect(back.history.past).toEqual([]);
    return back;
  }

  it("goes on when a run of arrow keys ends", () => {
    const c = visited();
    expect(combinedReducer(c, { kind: "endRun" })).toBe(c);
  });

  it("goes on when a folder is opened", () => {
    const opened = combinedReducer(visited(), {
      kind: "openFolders",
      open: ["/figs"],
    });
    expect(combinedReducer(opened, { kind: "endRun" })).toBe(opened);
  });

  it("isn't one step with an arrow key that moves a label", () => {
    const before = visited();
    const nudged = run(before, updateAnnotation("t1", { x: text.x + 1 }));
    const ended = combinedReducer(nudged, { kind: "endRun" });
    expect(ended.history.past).toHaveLength(2);
    const undone = combinedReducer(ended, { kind: "undo" });
    expect(undone.state).toEqual(before.state);
  });
});

describe("combinedReducer — undo/redo", () => {
  it("non-transient action pushes prev state onto past", () => {
    const c0 = startCombined();
    const c1 = combinedReducer(c0, {
      kind: "dispatch",
      action: setOuterGutter(false),
    });
    expect(c1.state.outerGutter).toBe(false);
    expect(c1.history.past).toHaveLength(1);
    expect(c1.history.past[0]!.outerGutter).toBe(true);
  });

  it("undo restores prior state", () => {
    let c = startCombined();
    c = combinedReducer(c, { kind: "dispatch", action: setOuterGutter(false) });
    c = combinedReducer(c, { kind: "undo" });
    expect(c.state.outerGutter).toBe(true); // initialFigureState default
    expect(c.history.future).toHaveLength(1);
  });

  it("redo replays the undone state", () => {
    let c = startCombined();
    c = combinedReducer(c, { kind: "dispatch", action: setOuterGutter(false) });
    c = combinedReducer(c, { kind: "undo" });
    c = combinedReducer(c, { kind: "redo" });
    expect(c.state.outerGutter).toBe(false);
    expect(c.history.future).toHaveLength(0);
  });

  it("redo flushes an uncommitted transient instead of baking it into past", () => {
    // Reproduces the 1.2 defect: commit B → undo → A → start a transient drag
    // (uncommitted) → redo. Without the flush guard, `redo` would push the
    // mid-drag transient onto `past` as if committed, so a following undo would
    // restore that mid-drag state.
    let c = startCombined();
    // Commit a real change (state "B"): outer gutter off.
    c = combinedReducer(c, { kind: "dispatch", action: setOuterGutter(false) });
    // Undo back to "A" (outer gutter on); "B" now sits in future (redoable).
    c = combinedReducer(c, { kind: "undo" });
    expect(c.state.outerGutter).toBe(true);
    expect(c.history.future).toHaveLength(1);

    // Begin a transient drag: scrub the global style with no commit().
    const variant = {
      ...DEFAULT_GLOBAL_STYLE,
      letters: { ...DEFAULT_GLOBAL_STYLE.letters, sizePt: 99 },
    };
    c = combinedReducer(c, {
      kind: "dispatch",
      action: setGlobalStyle(variant),
    });
    expect(c.state !== c.lastCommitted).toBe(true);

    // Redo now. The uncommitted transient is flushed (sealing the scrub as its
    // own step) and future is cleared, so redo is a no-op on the timeline.
    c = combinedReducer(c, { kind: "redo" });
    expect(c.state.globalStyle.letters.sizePt).toBe(99);
    expect(c.history.future).toHaveLength(0);

    // The next undo backs out the flushed transient scrub, landing on the
    // committed pre-drag state (outer gutter on) — NOT a mid-drag artifact.
    c = combinedReducer(c, { kind: "undo" });
    expect(c.state.globalStyle.letters.sizePt).toBe(
      initialFigureState().globalStyle.letters.sizePt,
    );
    expect(c.state.outerGutter).toBe(true);
  });

  it("transient SET_PANEL_TRANSFORM does not push a history entry", () => {
    // Place an image first so the panel has a transform to update.
    let c = startCombined();
    const panelId = c.state.panels[0]!.id;
    // Manually inject a placed image — we just want a panel with a transform.
    const stateWithImage: FigureState = {
      ...c.state,
      pool: [
        {
          id: "img1",
          filename: "x.png",
          filePath: "/x.png",
          mime: "image/png",
          width: 100,
          height: 100,
          bitDepth: 8,
        },
      ],
      panels: c.state.panels.map((p) =>
        p.id === panelId
          ? { ...p, imageId: "img1", transform: DEFAULT_TRANSFORM }
          : p,
      ),
    };
    c = {
      state: stateWithImage,
      history: { past: [], future: [] },
      lastCommitted: stateWithImage,
      openFolders: [],
    };

    c = combinedReducer(c, {
      kind: "dispatch",
      action: setPanelTransform(panelId, { ...DEFAULT_TRANSFORM, panX: 5 }),
    });
    expect(c.history.past).toHaveLength(0);
    expect(c.state.panels.find((p) => p.id === panelId)!.transform!.panX).toBe(
      5,
    );

    // commit() pushes the pre-drag state.
    c = combinedReducer(c, { kind: "commit" });
    expect(c.history.past).toHaveLength(1);
    expect(
      c.history.past[0]!.panels.find((p) => p.id === panelId)!.transform!.panX,
    ).toBe(0);
  });

  it("RESET_TO_STATE clears history", () => {
    let c = startCombined();
    c = combinedReducer(c, { kind: "dispatch", action: setOuterGutter(false) });
    expect(c.history.past).toHaveLength(1);
    const fresh = initialFigureState();
    c = combinedReducer(c, {
      kind: "dispatch",
      action: { type: "RESET_TO_STATE", state: fresh },
    });
    expect(c.history.past).toHaveLength(0);
    expect(c.history.future).toHaveLength(0);
  });
});

describe("transient actions coalesce until commit", () => {
  it("UPDATE_ANNOTATION dispatches do not push history until commit()", () => {
    const { result } = renderHook(() =>
      useHistoryReducer(initialFigureState()),
    );
    const seedAnno = {
      id: "t1",
      kind: "text" as const,
      x: 10,
      y: 10,
      text: "hi",
      z: 1,
      style: { color: "#000" },
    };
    act(() => result.current[1](addAnnotation(seedAnno)));
    act(() => void result.current[2].commit());
    // Three transient dispatches; no commit() between them.
    act(() => {
      result.current[1](updateAnnotation("t1", { text: "h" }));
      result.current[1](updateAnnotation("t1", { text: "hi" }));
      result.current[1](updateAnnotation("t1", { text: "hii" }));
    });
    expect(
      (result.current[0].annotations[0] as TextAnnotation | undefined)?.text,
    ).toBe("hii");
    // One undo flushes the three transient updates into a single step and
    // restores the prior committed state (text "hi" from addAnnotation).
    act(() => result.current[2].undo());
    expect(
      (result.current[0].annotations[0] as TextAnnotation | undefined)?.text,
    ).toBe("hi");
    // A second undo backs out the addAnnotation itself.
    act(() => result.current[2].undo());
    expect(result.current[0].annotations).toEqual([]);
  });

  it.each(["commit", "undo", "redo"] as const)(
    "%s makes no step of an edit that ends where it began",
    (kind) => {
      const c0 = [setOuterGutter(false), setGutterPx(20)].reduce<Combined>(
        (c, action) => combinedReducer(c, { kind: "dispatch", action }),
        startCombined(),
      );
      // Two steps, the second one undone, then 12 typed again as 1 and 12.
      const before = [{ kind: "commit" }, { kind: "undo" }] as const;
      const c1 = before.reduce<Combined>(combinedReducer, c0);
      const c2 = [setGutterPx(1), setGutterPx(12)].reduce<Combined>(
        (c, action) => combinedReducer(c, { kind: "dispatch", action }),
        c1,
      );
      expect(c2.state).not.toBe(c1.state);
      expect(c2.state).toEqual(c1.state);
      expect(combinedReducer(c2, { kind })).toEqual(
        combinedReducer(c1, { kind }),
      );
    },
  );

  it("ADD_ANNOTATIONS adds several in one undo step", () => {
    const { result } = renderHook(() =>
      useHistoryReducer(initialFigureState()),
    );
    const label = { kind: "text" as const, z: 5, x: 0, y: 0 };
    act(() =>
      result.current[1](
        addAnnotations([
          { ...label, id: "a", text: "a" },
          { ...label, id: "b", text: "b" },
        ]),
      ),
    );
    expect(result.current[0].annotations).toHaveLength(2);
    act(() => result.current[2].undo());
    expect(result.current[0].annotations).toEqual([]);
  });

  it("SET_GLOBAL_STYLE is transient", () => {
    const { result } = renderHook(() =>
      useHistoryReducer(initialFigureState()),
    );
    const variantA = {
      ...DEFAULT_GLOBAL_STYLE,
      letters: { ...DEFAULT_GLOBAL_STYLE.letters, sizePt: 14 },
    };
    const variantB = {
      ...DEFAULT_GLOBAL_STYLE,
      letters: { ...DEFAULT_GLOBAL_STYLE.letters, sizePt: 16 },
    };
    act(() => result.current[1](setGlobalStyle(variantA)));
    act(() => result.current[1](setGlobalStyle(variantB)));
    act(() => void result.current[2].commit());
    expect(result.current[0].globalStyle.letters.sizePt).toBe(16);
    act(() => result.current[2].undo());
    // Both transient dispatches collapse into one history step.
    expect(result.current[0].globalStyle.letters.sizePt).toBe(
      initialFigureState().globalStyle.letters.sizePt,
    );
  });

  it("a multi-move SET_TRACK_WEIGHT drag + commit is one undo step and preserves prior history", () => {
    const { result } = renderHook(() =>
      useHistoryReducer(initialFigureState()),
    );
    // Pre-existing committed history entry that must survive the drag.
    act(() => result.current[1](setOuterGutter(false)));
    act(() => void result.current[2].commit());
    expect(result.current[0].outerGutter).toBe(false);

    // Simulate a track-handle drag: many pointermove-driven dispatches,
    // no commit() between them (the real commit fires on pointerup).
    act(() => {
      result.current[1](setTrackWeightAction("col", 0, 0.4));
      result.current[1](setTrackWeightAction("col", 0, 0.45));
      result.current[1](setTrackWeightAction("col", 0, 0.6));
    });
    act(() => void result.current[2].commit());

    // Undo #1 backs out the whole drag in a single step, landing on the
    // pre-drag (but post-gutter) state.
    act(() => result.current[2].undo());
    expect(result.current[0].layout).toEqual(initialFigureState().layout);
    expect(result.current[0].outerGutter).toBe(false);

    // Undo #2 backs out the pre-existing gutter change — it was never
    // evicted by the drag's interim positions.
    act(() => result.current[2].undo());
    expect(result.current[0].outerGutter).toBe(true);
  });

  it("a multi-move RESIZE_PANEL_FREEFORM drag + commit is one undo step and preserves prior history", () => {
    const { result } = renderHook(() =>
      useHistoryReducer(initialFigureState()),
    );
    act(() => result.current[1](setOuterGutter(false)));
    act(() => void result.current[2].commit());
    const panelId = result.current[0].panels[0]!.id;
    const canvas = { widthPx: 400, heightPx: 400 };

    act(() => {
      result.current[1](
        resizePanelFreeformAction(panelId, "br", 10, 10, canvas),
      );
      result.current[1](
        resizePanelFreeformAction(panelId, "br", 20, 15, canvas),
      );
      result.current[1](
        resizePanelFreeformAction(panelId, "br", 30, 25, canvas),
      );
    });
    act(() => void result.current[2].commit());

    act(() => result.current[2].undo());
    expect(result.current[0].layout).toEqual(initialFigureState().layout);
    expect(result.current[0].outerGutter).toBe(false);

    act(() => result.current[2].undo());
    expect(result.current[0].outerGutter).toBe(true);
  });
});

describe("open folders", () => {
  const inFolder = (id: string) => ({ ...image(id), filePath: `/open/${id}` });
  const ids = (s: FigureState) => s.pool.map((item) => item.id);

  function setup() {
    __resetPanelIdsForTests();
    const { result } = renderHook(() =>
      useHistoryReducer(initialFigureState()),
    );
    return {
      state: () => result.current[0],
      history: () => result.current[2],
      dispatch: (...actions: FigureAction[]) =>
        act(() => actions.forEach((a) => result.current[1](a))),
      open: (...folders: string[]) =>
        act(() => result.current[2].setOpenFolders(folders)),
      refresh: (file: OriginalFile, saved = result.current[0]) => {
        let now = saved;
        act(() => {
          now = result.current[2].refreshFiles([file], saved);
        });
        return now;
      },
      undo: () => act(() => result.current[2].undo()),
      redo: () => act(() => result.current[2].redo()),
    };
  }

  it.each<[string, FigureAction]>([
    ["removed", unplacePanel("panel-2")],
    ["replaced", placeImages([image("other")], "panel-2")],
    ["lost with its column", resizeGrid(2, 1)],
  ])(
    "an image leaves when %s, and one Undo brings all back",
    (_how, action) => {
      const h = setup();
      h.open("/open");
      h.dispatch(
        importImages([image("other")]),
        placeImages([inFolder("a")], "panel-2"),
        setImageCalibration("a", {
          unit: "um",
          pixelsPerUnit: 4,
          source: "manual",
        }),
        addAnnotation({
          id: "bar",
          kind: "scalebar",
          z: 1,
          panelId: "panel-2",
          imageId: "a",
          lengthValue: 10,
          lengthUnit: "um",
        }),
      );
      const before = h.state();
      expect(ids(before)).toEqual(["other", "a"]);
      h.dispatch(action);
      expect(ids(h.state())).toEqual(["other"]);
      expect(h.state().annotations).toEqual([]);
      h.undo();
      expect(h.state()).toBe(before);
    },
  );

  it("an image leaves when merged away, and one Undo brings it back", () => {
    const h = setup();
    h.open("/open");
    h.dispatch(
      placeImages([inFolder("a")], "panel-1"),
      placeImages([inFolder("b")], "panel-2"),
    );
    const before = h.state();
    h.dispatch(
      mergeCells([
        { row: 0, col: 0 },
        { row: 0, col: 1 },
      ]),
    );
    expect(ids(h.state())).toEqual(["a"]);
    h.undo();
    expect(h.state()).toBe(before);
  });

  it("several placed images are one step", () => {
    const h = setup();
    h.open("/open");
    h.dispatch(placeImages([inFolder("old")], "panel-2"));
    const before = h.state();
    h.dispatch(placeImages(["1", "2", "3", "4"].map(inFolder), "panel-2"));
    expect(h.state().panels.map((p) => p.imageId)).toEqual([
      undefined,
      "1",
      "2",
      "3",
    ]);
    expect(ids(h.state())).toEqual(["1", "2", "3"]);
    h.undo();
    expect(h.state()).toBe(before);
  });

  it("a spare copy leaves with its panel, and one Undo brings it back (D16)", () => {
    const h = setup();
    const copy = (id: string) => ({ ...image(id), filePath: "/figs/a.png" });
    h.dispatch(placeImages([copy("1"), copy("2")], "panel-1"));
    const before = h.state();
    h.dispatch(unplacePanel("panel-2"));
    expect(ids(h.state())).toEqual(["1"]);
    h.undo();
    expect(h.state()).toBe(before);
    h.redo();
    expect(ids(h.state())).toEqual(["1"]);
  });

  it("opening a folder takes its unplaced images out of every state", () => {
    const h = setup();
    h.dispatch(
      importImages([inFolder("a"), image("other")]),
      placeIntoPanel("a", "panel-1"),
      unplacePanel("panel-1"),
    );
    h.undo();
    h.open("/open");
    expect(ids(h.state())).toEqual(["a", "other"]);
    h.redo();
    expect(ids(h.state())).toEqual(["other"]);
    h.undo();
    h.undo();
    expect(ids(h.state())).toEqual(["other"]);
  });

  it("opening a folder is no step, and leaves an open edit open", () => {
    const h = setup();
    h.dispatch(importImages([inFolder("a"), image("other")]));
    h.open("/open");
    h.undo();
    expect(h.history().canUndo).toBe(false);
    h.redo();
    h.dispatch(setGutterPx(30));
    h.open("/open", "/figs");
    expect(h.state().gutterPx).toBe(30);
    expect(ids(h.state())).toEqual([]);
    h.undo();
    expect(h.state().gutterPx).toBe(12);
  });

  it("opening a folder leaves no step that does nothing", () => {
    const h = setup();
    h.dispatch(importImages([inFolder("a")]));
    h.open("/open");
    expect(h.history().canUndo).toBe(false);

    h.open();
    h.dispatch(setOuterGutter(false), importImages([inFolder("a")]));
    h.undo();
    h.open("/open");
    expect(h.history().canRedo).toBe(false);
    h.undo();
    expect(h.state().outerGutter).toBe(true);
  });

  it("a state with nothing to drop stays the very same", () => {
    const h = setup();
    const empty = h.state();
    h.dispatch(placeImages([inFolder("a"), image("other")], "panel-1"));
    const placed = h.state();
    h.open("/open");
    expect(h.state()).toBe(placed);
    h.undo();
    expect(h.state()).toBe(empty);
    h.redo();
    expect(h.state()).toBe(placed);
  });

  it("what a file holds now is no step, and neither Undo nor Redo takes it back", () => {
    const h = setup();
    const sizes = () => h.state().pool.map((item) => item.width);
    h.dispatch(placeImages([image("a"), image("b")], "panel-1"));
    h.dispatch(setOuterGutter(false));
    h.dispatch(setOuterGutter(true));
    h.undo();
    const { filePath, mime, height, bitDepth } = image("a");
    const stamp = { bytes: 2, mtimeMs: 2 };
    const now = { filePath, mime, width: 7, height, bitDepth, stamp };
    h.refresh(now);
    expect(sizes()).toEqual([7, 200]);
    h.redo();
    expect([sizes(), h.state().outerGutter]).toEqual([[7, 200], true]);
    h.undo();
    h.undo();
    expect([sizes(), h.state().outerGutter]).toEqual([[7, 200], true]);
    h.undo();
    expect(sizes()).toEqual([]);
    h.redo();
    expect(sizes()).toEqual([7, 200]);
  });

  it("a changed file leaves a figure without changes as it is", () => {
    const h = setup();
    h.dispatch(placeImages([image("a")], "panel-1"));
    const saved = h.state();
    h.dispatch(setOuterGutter(false));
    const { filename: _name, id: _id, ...file } = image("a");
    const stamp = { bytes: 2, mtimeMs: 2 };
    const now = h.refresh({ ...file, width: 7, stamp }, saved);
    expect(h.state()).not.toBe(now);
    h.undo();
    expect(h.state()).toBe(now);
  });

  it("a changed file leaves an open edit open", () => {
    const h = setup();
    h.dispatch(placeImages([image("a")], "panel-1"));
    h.dispatch(setGutterPx(30));
    const { filename: _name, id: _id, ...file } = image("a");
    const stamp = { bytes: 2, mtimeMs: 2 };
    h.refresh({ ...file, width: 7, stamp });
    h.undo();
    expect([h.state().gutterPx, h.state().pool[0]?.width]).toEqual([12, 7]);
  });

  it("opening a folder in a loaded project leaves nothing to undo", () => {
    const h = setup();
    const pool = [inFolder("a"), image("other")];
    const state = { ...initialFigureState(), pool };
    h.dispatch({ type: "RESET_TO_STATE", state });
    h.open("/open");
    expect(ids(h.state())).toEqual(["other"]);
    expect(h.history().canUndo).toBe(false);
  });

  it.each<[string, (h: ReturnType<typeof setup>) => void]>([
    ["Undo", (h) => h.undo()],
    [
      "Redo",
      (h) => {
        h.undo();
        h.redo();
      },
    ],
    [
      "loading a project",
      (h) =>
        h.dispatch({ type: "RESET_TO_STATE", state: initialFigureState() }),
    ],
  ])("the folders stay open after %s", (_what, doIt) => {
    const h = setup();
    h.open("/open");
    h.dispatch(setOuterGutter(false));
    doIt(h);
    h.dispatch(importImages([inFolder("a"), image("other")]));
    expect(ids(h.state())).toEqual(["other"]);
  });
});

describe("TRANSIENT_ACTIONS categorization is exhaustive", () => {
  // Table-driven guard: every FigureAction["type"] must be explicitly
  // categorized here. TypeScript enforces exhaustiveness on this Record —
  // adding a new FigureAction variant without adding a key is a compile
  // error, which pnpm typecheck/lint catches. That forces a conscious
  // transient/history decision for every new action instead of silently
  // defaulting to "pushes history on every dispatch".
  const CATEGORIZATION: Record<FigureAction["type"], "transient" | "history"> =
    {
      ADD_TO_POOL: "history",
      IMPORT_IMAGES: "history",
      SWAP_PANELS: "history",
      PLACE_IMAGES: "history",
      UNPLACE_PANELS: "history",
      REMOVE_FROM_POOL: "history",
      RELINK_POOL_IMAGE: "history",
      // Never dispatched: `refreshFiles` puts it into every state.
      REFRESH_FILES: "history",
      RESIZE_GRID: "history",
      // Field-driven: dispatched on every keystroke, or every movement in the
      // color picker; coalesced on commit().
      SET_GUTTER_PX: "transient",
      SET_GUTTER_COLOR: "transient",
      SET_OUTER_GUTTER: "history",
      MERGE_CELLS: "history",
      UNMERGE_PANEL: "history",
      // Drag-driven: dispatched on every pointermove of a pan/zoom drag,
      // coalesced into one undo step by commit() on pointerup.
      SET_PANEL_TRANSFORM: "transient",
      SET_PANEL_FIT: "history",
      ROTATE_PANEL_90: "history",
      FLIP_PANEL_H: "history",
      FLIP_PANEL_V: "history",
      RESET_PANEL_TRANSFORM: "history",
      SET_PANEL_CROP: "history",
      RESET_PANEL_CROP: "history",
      ADD_ANNOTATION: "history",
      ADD_ANNOTATIONS: "history",
      // Drag-driven: dispatched on every pointermove while dragging/resizing
      // an annotation or typing in its inline editor; coalesced on commit().
      UPDATE_ANNOTATION: "transient",
      REMOVE_ANNOTATION: "history",
      // Field-driven, like the gutter fields.
      BULK_UPDATE_ANNOS: "transient",
      BULK_REMOVE_ANNOS: "history",
      // Field-driven, like the gutter fields.
      SET_OWN_STYLE: "transient",
      SCALE_SIZES: "transient",
      SET_LETTER_TEXT: "transient",
      RESET_OWN_STYLES: "history",
      SET_LETTER_PATTERN: "history",
      // Drag-driven: dispatched continuously while scrubbing a style control
      // (e.g. a color/size slider with live preview); coalesced on commit().
      SET_GLOBAL_STYLE: "transient",
      SET_IMAGE_CALIBRATION: "history",
      SET_PANEL_HIDDEN: "history",
      DELETE_PANEL: "history",
      RESTORE_PANEL_AT: "history",
      // Not routed through TRANSIENT_ACTIONS at all — handled specially in
      // combinedReducer, which clears history wholesale on project load.
      RESET_TO_STATE: "history",
      // Drag-driven: dispatched on every pointermove of a track-handle drag,
      // coalesced into one undo step by commit() on pointerup.
      SET_TRACK_WEIGHT: "transient",
      // Drag-driven: dispatched on every pointermove of a corner-handle
      // free-form resize, coalesced into one undo step by commit() on
      // pointerup.
      RESIZE_PANEL_FREEFORM: "transient",
      RESET_TO_UNIFORM_GRID: "history",
    };

  it("agrees with TRANSIENT_ACTIONS for every action type", () => {
    for (const [type, expected] of Object.entries(CATEGORIZATION)) {
      const isTransient = TRANSIENT_ACTIONS.has(type as FigureAction["type"]);
      expect(isTransient ? "transient" : "history").toBe(expected);
    }
  });

  it("TRANSIENT_ACTIONS has no entries missing from the categorization table", () => {
    for (const type of TRANSIENT_ACTIONS) {
      expect(CATEGORIZATION[type]).toBe("transient");
    }
  });
});
