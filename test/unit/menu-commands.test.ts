import { describe, expect, it, vi } from "vitest";
import { menuCommands } from "../../src/renderer/components/ContextMenu/menu-commands";
import type { FigureAction } from "../../src/renderer/model/figure-actions";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import type { PanelInteraction } from "../../src/renderer/model/panel-interaction";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import { hitFigure, image, label } from "../helpers/figures";

function setup(scaleBarUnit: "um" | "px" = "um") {
  const cell = { rowSpan: 1, colSpan: 1, transform: DEFAULT_TRANSFORM };
  const state: FigureState = {
    ...initialFigureState(),
    rows: 1,
    cols: 3,
    pool: [
      image("raw"),
      {
        ...image("calibrated"),
        calibration: { unit: "um", pixelsPerUnit: 1, source: "manual" },
      },
      image("unplaced"),
    ],
    panels: [
      { id: "p1", row: 0, col: 0, ...cell, imageId: "raw" },
      { id: "p2", row: 0, col: 1, ...cell, imageId: "calibrated" },
      { id: "p3", row: 0, col: 2, rowSpan: 1, colSpan: 1 },
    ],
    annotations: [label("a", 300, 50), { ...label("b", 300, 50), text: "b" }],
  };
  const calls = {
    dispatch: vi.fn<(action: FigureAction) => void>(),
    selectAnnotations: vi.fn<(ids: ReadonlySet<string>) => void>(),
    clearCellsAndFiles: vi.fn(),
    addScaleBar: vi.fn(),
    calibrateForScaleBar: vi.fn(),
  };
  let interaction: PanelInteraction = { mode: "editing", panelId: "p1" };
  const commands = menuCommands({
    ...calls,
    state,
    hit: hitFigure(state),
    symbolId: "arrow-filled-right",
    scaleBarUnit,
    wrapperRef: { current: null },
    focusedPanelId: "p1",
    setPanelInteraction: (next) => {
      interaction = typeof next === "function" ? next(interaction) : next;
    },
  });
  return { commands, calls, interaction: () => interaction };
}

describe("menuCommands", () => {
  it("adds a bar in px to an image without a scale", () => {
    const { commands, calls } = setup("px");
    commands.onAddScaleBar("p1");
    expect(calls.addScaleBar).toHaveBeenCalledWith("p1");
    expect(calls.calibrateForScaleBar).not.toHaveBeenCalled();
  });

  it("calibrates an image first when it has no scale", () => {
    const { commands, calls } = setup();
    commands.onAddScaleBar("p1");
    expect(calls.calibrateForScaleBar).toHaveBeenCalledWith("raw", "p1");
    expect(calls.addScaleBar).not.toHaveBeenCalled();
  });

  it("adds a scale bar at once to a calibrated image, and none without one", () => {
    const { commands, calls } = setup();
    commands.onAddScaleBar("p3");
    expect(calls.addScaleBar).not.toHaveBeenCalled();
    commands.onAddScaleBar("p2");
    expect(calls.addScaleBar).toHaveBeenCalledWith("p2");
    expect(calls.calibrateForScaleBar).not.toHaveBeenCalled();
  });

  it("duplicates only the given annotations, and selects the copies", () => {
    const { commands, calls } = setup();
    commands.onDuplicate(["b"]);
    const action = calls.dispatch.mock.calls[0]?.[0];
    if (action?.type !== "ADD_ANNOTATIONS") throw new Error("nothing added");
    expect(action.annotations).toMatchObject([{ kind: "text", text: "b" }]);
    expect(calls.selectAnnotations).toHaveBeenCalledWith(
      new Set(action.annotations.map((a) => a.id)),
    );
  });

  it("selects all of a kind, and nothing else", () => {
    const { commands, calls } = setup();
    commands.onSelectAll("text");
    expect(calls.selectAnnotations).toHaveBeenLastCalledWith(
      new Set(["a", "b"]),
    );
    commands.onSelectAll("letter");
    expect(calls.selectAnnotations).toHaveBeenLastCalledWith(
      new Set(["letter:p1", "letter:p2", "letter:p3"]),
    );
    expect(calls.dispatch).not.toHaveBeenCalled();
  });

  it("shows a file in the figure, and ends Frame mode", () => {
    const { commands, calls, interaction } = setup();
    commands.onShowInFigure([{ path: "/figs/unplaced.png" }]);
    expect(calls.clearCellsAndFiles).not.toHaveBeenCalled();
    commands.onShowInFigure([{ path: "/figs/raw.png" }]);
    expect(interaction()).toEqual({ mode: "selected", panelId: "p1" });
    commands.onShowInFigure([{ path: "/figs/calibrated.png" }]);
    expect(interaction()).toEqual({ mode: "selected", panelId: "p2" });
    expect(calls.selectAnnotations).toHaveBeenLastCalledWith(new Set());
  });
});
