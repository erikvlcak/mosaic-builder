import { describe, it, expect, beforeEach } from "vitest";
import {
  initialFigureState,
  figureReducer,
  __resetPanelIdsForTests,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import {
  addToPool,
  placeIntoPanel,
} from "../../src/renderer/model/figure-actions";
import { findPanelAt } from "../../src/renderer/model/panels";
import { previewForDrop } from "../../src/renderer/dnd/preview-for-drop";
import type { ImagePoolItem } from "../../src/renderer/model/pool";

const IMG_A: ImagePoolItem = {
  id: "a",
  filename: "a.png",
  filePath: "/x",
  mime: "image/png",
  width: 1,
  height: 1,
  bitDepth: 8,
};
const IMG_B: ImagePoolItem = {
  id: "b",
  filename: "b.png",
  filePath: "/y",
  mime: "image/png",
  width: 1,
  height: 1,
  bitDepth: 8,
};

function panelIdAt(s: FigureState, row: number, col: number): string {
  const p = findPanelAt(s.panels, row, col);
  if (p === null) throw new Error("no panel");
  return p.id;
}

describe("previewForDrop", () => {
  beforeEach(() => {
    __resetPanelIdsForTests();
  });

  it("null hover → invalid", () => {
    let s = initialFigureState();
    s = figureReducer(s, addToPool(IMG_A));
    const panelId = panelIdAt(s, 0, 0);
    s = figureReducer(s, placeIntoPanel("a", panelId));
    const r = previewForDrop(s, { kind: "panel", panelId }, null);
    expect(r).toEqual({ valid: false });
  });

  it("canvas drag of a panel's image → its image lands, the other one goes back", () => {
    let s = initialFigureState();
    s = figureReducer(s, addToPool(IMG_A));
    s = figureReducer(s, addToPool(IMG_B));
    const p1 = panelIdAt(s, 0, 0);
    const p2 = panelIdAt(s, 0, 1);
    const empty = panelIdAt(s, 1, 0);
    s = figureReducer(s, placeIntoPanel("a", p1));
    s = figureReducer(s, placeIntoPanel("b", p2));
    const over = (panelId: string, hovered: string) =>
      previewForDrop(s, { kind: "panel", panelId }, hovered);
    expect(over(p1, p2)).toEqual({
      valid: true,
      targetImageId: "a",
      sourceGhost: { panelId: p1, imageId: "b" },
    });
    expect(over(p1, empty)).toEqual({ valid: true, targetImageId: "a" });
    expect(over(p1, p1)).toEqual({ valid: false });
    expect(over(empty, p2)).toEqual({ valid: false });
  });
});
