import { describe, expect, it, vi } from "vitest";
import { menuCommands } from "../../src/renderer/components/ContextMenu/menu-commands";
import type { TextAnnotation } from "../../src/renderer/model/annotations";
import { initialDefaultSymbolStyle } from "../../src/renderer/model/default-symbol-style";
import type { FigureAction } from "../../src/renderer/model/figure-actions";
import { deriveFigure } from "../../src/renderer/model/figure-derivations";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import type { PanelInteraction } from "../../src/renderer/model/panel-interaction";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import type { ImagePoolItem } from "../../src/renderer/model/pool";

function image(id: string, more?: Partial<ImagePoolItem>): ImagePoolItem {
  return {
    id,
    filename: `${id}.png`,
    filePath: `/${id}.png`,
    mime: "image/png",
    width: 400,
    height: 300,
    bitDepth: 8,
    ...more,
  };
}

function label(id: string): TextAnnotation {
  return {
    id,
    kind: "text",
    z: 1,
    x: 300,
    y: 50,
    text: id,
    font: "Arial",
    sizePt: 10,
    bold: false,
    italic: false,
    color: "#000000",
  };
}

function setup() {
  const cell = { rowSpan: 1, colSpan: 1, transform: DEFAULT_TRANSFORM };
  const state: FigureState = {
    ...initialFigureState(),
    rows: 1,
    cols: 3,
    pool: [
      image("raw"),
      image("calibrated", {
        calibration: { unit: "um", pixelsPerUnit: 1, source: "manual" },
      }),
      image("in-tray"),
    ],
    panels: [
      { id: "p1", row: 0, col: 0, ...cell, imageId: "raw" },
      { id: "p2", row: 0, col: 1, ...cell, imageId: "calibrated" },
      { id: "p3", row: 0, col: 2, rowSpan: 1, colSpan: 1 },
    ],
    annotations: [label("a"), label("b")],
  };
  const calls = {
    dispatch: vi.fn<(action: FigureAction) => void>(),
    selectAnnotations: vi.fn<(ids: ReadonlySet<string>) => void>(),
    clearCells: vi.fn(),
    addScaleBar: vi.fn(),
    calibrateForScaleBar: vi.fn(),
  };
  let interaction: PanelInteraction = { mode: "editing", panelId: "p1" };
  const commands = menuCommands({
    ...calls,
    state,
    hit: {
      figure: deriveFigure(state, {
        canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
      }),
      panelRectsById: new Map(),
      imagesById: new Map(state.pool.map((i) => [i.id, i])),
    },
    symbolStyle: initialDefaultSymbolStyle(),
    wrapperRef: { current: null },
    setPanelInteraction: (next) => {
      interaction = typeof next === "function" ? next(interaction) : next;
    },
  });
  return { commands, calls, interaction: () => interaction };
}

describe("menuCommands", () => {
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

  it("shows an image in the figure, and keeps the framed one framed", () => {
    const { commands, calls, interaction } = setup();
    commands.onShowInFigure("in-tray");
    expect(calls.clearCells).not.toHaveBeenCalled();
    commands.onShowInFigure("raw");
    expect(interaction()).toEqual({ mode: "editing", panelId: "p1" });
    commands.onShowInFigure("calibrated");
    expect(interaction()).toEqual({ mode: "selected", panelId: "p2" });
    expect(calls.selectAnnotations).toHaveBeenLastCalledWith(new Set());
  });
});
