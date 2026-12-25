/**
 * How annotations are placed, moved and copied. Pure: the tools and the
 * right-click menu share it, so both bind to the image below in the same way
 * (right-click menu, design D22).
 */

import {
  anchorFromFigure,
  imageContextAt,
  type HitFigure,
  type UserAnno,
} from "../../interaction/figure-hit";
import type {
  Annotation,
  ImageAnchor,
  ScaleBarAnnotation,
  SymbolAnnotation,
  TextAnnotation,
} from "../../model/annotations";
import type { DefaultScalebarStyle } from "../../model/default-scalebar-style";
import type { DefaultSymbolStyle } from "../../model/default-symbol-style";
import type { DefaultTextStyle } from "../../model/default-text-style";

type PointAnnotation = TextAnnotation | SymbolAnnotation;

const DEFAULT_SYMBOL_SIZE = 60;

// Default z-values for new annotations: scalebar always on top so it can't be hidden;
// text mid-stack so it overlays symbols; symbols at bottom as backdrop.
const Z_TEXT = 5;
const Z_SYMBOL = 1;
const Z_SCALEBAR = 10;

/** In figure px. */
export const DUPLICATE_OFFSET_PX = 12;

// Down and right, or the first way that keeps a copy on its image and in the
// figure.
const DUPLICATE_OFFSETS = [
  [DUPLICATE_OFFSET_PX, DUPLICATE_OFFSET_PX],
  [-DUPLICATE_OFFSET_PX, DUPLICATE_OFFSET_PX],
  [DUPLICATE_OFFSET_PX, -DUPLICATE_OFFSET_PX],
  [-DUPLICATE_OFFSET_PX, -DUPLICATE_OFFSET_PX],
] as const;

export function newAnnoId(): string {
  return crypto.randomUUID();
}

/**
 * What binds a new annotation to the image at its point, so that it follows
 * the image to another panel. Null beside an image.
 */
function imageBinding(
  fx: number,
  fy: number,
  hit: HitFigure,
): { imageId: string; panelId: string; anchor: ImageAnchor } | null {
  const ctx = imageContextAt(fx, fy, hit);
  if (ctx?.panel.panelId === undefined) return null;
  const anchor = anchorFromFigure(fx, fy, ctx);
  if (anchor === null) return null;
  return { imageId: ctx.imageId, panelId: ctx.panel.panelId, anchor };
}

export function newText(
  fx: number,
  fy: number,
  text: string,
  style: DefaultTextStyle,
  hit: HitFigure,
): TextAnnotation {
  return {
    id: newAnnoId(),
    kind: "text",
    z: Z_TEXT,
    x: fx,
    y: fy,
    text,
    font: style.font,
    sizePt: style.sizePt,
    bold: style.bold,
    italic: style.italic,
    color: style.color,
    ...(style.bgColor !== undefined ? { bgColor: style.bgColor } : {}),
    ...(style.halo === true ? { halo: true } : {}),
    ...imageBinding(fx, fy, hit),
  };
}

export function newSymbol(
  fx: number,
  fy: number,
  style: DefaultSymbolStyle,
  hit: HitFigure,
): SymbolAnnotation {
  return {
    id: newAnnoId(),
    kind: "symbol",
    z: Z_SYMBOL,
    symbolId: style.symbolId,
    x: fx,
    y: fy,
    sizePx: DEFAULT_SYMBOL_SIZE,
    rotationDeg: 0,
    color: style.color,
    strokeWidthPx: style.strokeWidthPx,
    fillMode: style.fillMode,
    strokeStyle: style.strokeStyle,
    ...imageBinding(fx, fy, hit),
  };
}

/** Bound to the image as well as the panel: the calibration is the image's. */
export function newScaleBar(
  panelId: string,
  imageId: string,
  style: DefaultScalebarStyle,
): ScaleBarAnnotation {
  return {
    id: newAnnoId(),
    kind: "scalebar",
    z: Z_SCALEBAR,
    panelId,
    imageId,
    lengthValue: style.lengthValue,
    lengthUnit: style.lengthUnit,
    cornerOverride: style.cornerOverride,
  };
}

/**
 * The patch that moves an annotation by `(dx, dy)` figure px, and binds it to
 * the image it is now on, or to none. Bound to an image it isn't on, it would
 * jump there as soon as that image is drawn differently. Null for a scale bar,
 * which has a corner instead of a point.
 */
export function movePatch(
  a: UserAnno,
  dx: number,
  dy: number,
  hit: HitFigure,
): Partial<Annotation> | null {
  if (a.kind === "scalebar") return null;
  const x = a.x + dx;
  const y = a.y + dy;
  const none = { imageId: undefined, panelId: undefined, anchor: undefined };
  // The reducer removes a field that is undefined, but the type of a patch has
  // no word for it (exactOptionalPropertyTypes).
  return {
    x,
    y,
    ...(imageBinding(x, y, hit) ?? none),
  } as Partial<PointAnnotation>;
}

function movedCopy(
  a: PointAnnotation,
  [dx, dy]: readonly [number, number],
  hit: HitFigure,
): PointAnnotation {
  const { imageId: _image, panelId: _panel, anchor: _anchor, ...rest } = a;
  const x = a.x + dx;
  const y = a.y + dy;
  return { ...rest, x, y, ...imageBinding(x, y, hit) };
}

/**
 * Copies of the text and symbols. Letters belong to their panels and scale
 * bars to their image, so neither is copied (right-click menu, design D15).
 */
export function duplicateAnnotations(
  annotations: readonly Annotation[],
  hit: HitFigure,
): Annotation[] {
  const { widthPx, heightPx } = hit.figure.canvas;
  // In files from before, one that was dragged off its image is still bound
  // to it. Its copy is bound to what it is on.
  const originals = annotations
    .filter((a): a is PointAnnotation => a.kind !== "scalebar")
    .map((a) => movedCopy(a, [0, 0], hit));

  function keepsPlace(
    a: PointAnnotation,
    offset: readonly [number, number],
  ): boolean {
    const { x, y, imageId } = movedCopy(a, offset, hit);
    const inFigure = x >= 0 && x < widthPx && y >= 0 && y < heightPx;
    return inFigure && imageId === a.imageId;
  }

  // The same way for all, so that a label stays beside its arrow.
  const shared = DUPLICATE_OFFSETS.find((offset) =>
    originals.every((a) => keepsPlace(a, offset)),
  );
  return originals.map((a) => {
    const offset =
      shared ??
      DUPLICATE_OFFSETS.find((o) => keepsPlace(a, o)) ??
      DUPLICATE_OFFSETS[0];
    return { ...movedCopy(a, offset, hit), id: newAnnoId() };
  });
}
