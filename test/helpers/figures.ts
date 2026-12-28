import type { NewBarLength } from "../../src/renderer/components/Annotations/new-annotation";
import type { HitFigure } from "../../src/renderer/interaction/figure-hit";
import {
  placeImages,
  type FigureAction,
} from "../../src/renderer/model/figure-actions";
import type { TextAnnotation } from "../../src/renderer/model/annotations";
import { deriveFigure } from "../../src/renderer/model/figure-derivations";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { DEFAULT_TRANSFORM, type Panel } from "../../src/renderer/model/panels";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import { computePanelRects } from "../../src/renderer/render/coords";

export const CANVAS = { widthPx: 800, heightPx: 600, background: "#FFFFFF" };

/** A panel of one cell. */
export const panel = (
  id: string,
  row: number,
  col: number,
  more?: Partial<Panel>,
): Panel => ({ id, row, col, rowSpan: 1, colSpan: 1, ...more });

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

/** This file in the first panel, with a typed scale and a bar that uses it. */
export function figureWithScaleBar(
  filePath: string,
  width: number,
  height: number,
): FigureState {
  const blank = initialFigureState();
  const [first, ...others] = blank.panels;
  return {
    ...blank,
    pool: [
      {
        ...image("cells"),
        filePath,
        width,
        height,
        calibration: { unit: "um", pixelsPerUnit: 5, source: "manual" },
      },
    ],
    panels: [
      { ...first!, imageId: "cells", transform: DEFAULT_TRANSFORM },
      ...others,
    ],
    annotations: [
      {
        id: "bar",
        kind: "scalebar",
        z: 1,
        panelId: first!.id,
        lengthValue: 50,
        lengthUnit: "um",
      },
    ],
  };
}

/** What the next bar is offered while nobody has typed a length. */
export const ANY_LENGTH: NewBarLength = { lengthValue: null, lengthUnit: "um" };

/** For an image that is in the pool already. */
export const placeIntoPanel = (
  imageId: string,
  panelId: string,
): FigureAction => placeImages([image(imageId)], panelId);

/** "hello" in black, with its top left corner at (x, y). */
export const label = (id: string, x: number, y: number): TextAnnotation => ({
  id,
  kind: "text",
  z: 5,
  x,
  y,
  text: "hello",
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
