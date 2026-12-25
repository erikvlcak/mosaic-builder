import { describe, it, expect, beforeEach } from "vitest";
import {
  initialFigureState,
  figureReducer,
  __resetPanelIdsForTests,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { addToPool } from "../../src/renderer/model/figure-actions";
import { findPanelAt } from "../../src/renderer/model/panels";
import { dispatchDrop } from "../../src/renderer/dnd/dispatch-drop";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import { placeIntoPanel } from "../helpers/figures";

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

describe("dispatchDrop", () => {
  beforeEach(() => {
    __resetPanelIdsForTests();
  });

  it("canvas drag of a panel's image swaps the two panels, or moves it", () => {
    let s = initialFigureState();
    s = figureReducer(s, addToPool(IMG_A));
    s = figureReducer(s, addToPool(IMG_B));
    const p1 = panelIdAt(s, 0, 0);
    const p2 = panelIdAt(s, 0, 1);
    const empty = panelIdAt(s, 1, 0);
    s = figureReducer(s, placeIntoPanel("a", p1));
    s = figureReducer(s, placeIntoPanel("b", p2));
    const drop = (panelId: string, targetPanelId: string) =>
      dispatchDrop(s, { from: { panelId }, targetPanelId });
    const swap = { type: "SWAP_PANELS", aPanelId: p1 };
    expect(drop(p1, p2)).toEqual({ ...swap, bPanelId: p2 });
    expect(drop(p1, empty)).toEqual({ ...swap, bPanelId: empty });
    expect(drop(p1, p1)).toBe(null);
    // It lost its image during the drag.
    expect(drop(empty, p2)).toBe(null);
  });
});
