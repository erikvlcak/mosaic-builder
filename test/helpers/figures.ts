import type { HitFigure } from "../../src/renderer/interaction/figure-hit";
import type { TextAnnotation } from "../../src/renderer/model/annotations";
import { deriveFigure } from "../../src/renderer/model/figure-derivations";
import type { FigureState } from "../../src/renderer/model/figure-state";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import { computePanelRects } from "../../src/renderer/render/coords";

export const CANVAS = { widthPx: 800, heightPx: 600, background: "#FFFFFF" };

/** An image of 200 × 100 px that isn't calibrated. */
export const image = (id: string): ImagePoolItem => ({
  id,
  filename: `${id}.png`,
  filePath: `/figs/${id}.png`,
  mime: "image/png",
  width: 200,
  height: 100,
  bitDepth: 8,
});

/** "hello" in black, with its top left corner at (x, y). */
export const label = (id: string, x: number, y: number): TextAnnotation => ({
  id,
  kind: "text",
  z: 5,
  x,
  y,
  text: "hello",
  font: "Arial",
  sizePt: 12,
  bold: false,
  italic: false,
  color: "#000000",
});

/** The figure of 800 × 600 px as `DocumentView` hands it to the hit tests. */
export function hitFigure(state: FigureState): HitFigure {
  const figure = deriveFigure(state, { canvas: CANVAS });
  const rects = computePanelRects(figure);
  return {
    figure,
    panelRectsById: new Map(
      figure.panels.map((p, i) => [p.panelId!, rects[i]!]),
    ),
    imagesById: new Map(state.pool.map((item) => [item.id, item])),
  };
}
