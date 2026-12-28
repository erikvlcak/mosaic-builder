/**
 * How annotations are placed, moved and copied. Pure: the tools and the
 * right-click menu share it, so both bind to the image below in the same way
 * (right-click menu, design D22).
 */

import {
  anchorFromFigure,
  imageContextAt,
  imageContextOf,
  panelAt,
  type HitFigure,
  type UserAnno,
} from "../../interaction/figure-hit";
import type {
  Annotation,
  BarLength,
  ImageAnchor,
  ScaleBarAnnotation,
  SymbolAnnotation,
  TextAnnotation,
} from "../../model/annotations";
import type { Corner } from "../../model/global-style";
import { letterLook, scaleBarLook } from "../../model/own-style";
import { tiePoints } from "../../model/relocate-anno";
import { fittingLength, isBarTooLong } from "../../render/scalebar";

type PointAnnotation = TextAnnotation | SymbolAnnotation;

/** What the next scale bar is offered. A session's, and no part of the figure. */
export interface NewBarLength {
  /** Null until the user types one: each bar gets one that fits its image. */
  lengthValue: number | null;
  lengthUnit: BarLength["lengthUnit"];
}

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

interface Binding {
  panelId?: string;
  imageId?: string;
  anchor?: ImageAnchor;
}

/**
 * What a label belongs to where it stands: the image below it, or else the
 * panel, or else the figure. It then goes along with that.
 */
function bindingOf(a: PointAnnotation, hit: HitFigure): Binding {
  const points = tiePoints(a, hit.figure.globalStyle);
  for (const { x, y } of points) {
    const ctx = imageContextAt(x, y, hit);
    const anchor = ctx === null ? null : anchorFromFigure(x, y, ctx);
    if (ctx?.panel.panelId === undefined || anchor === null) continue;
    return { imageId: ctx.imageId, panelId: ctx.panel.panelId, anchor };
  }
  for (const { x, y } of points) {
    const panelId = panelAt(hit.panelRectsById, x, y);
    if (panelId !== null) return { panelId };
  }
  return {};
}

function bound<A extends PointAnnotation>(a: A, hit: HitFigure): A {
  return { ...a, ...bindingOf(a, hit) };
}

/** What is new sets nothing itself: it looks like the figure's others. */
export function newText(
  fx: number,
  fy: number,
  text: string,
  hit: HitFigure,
): TextAnnotation {
  const label: TextAnnotation = {
    id: newAnnoId(),
    kind: "text",
    z: Z_TEXT,
    x: fx,
    y: fy,
    text,
  };
  return bound(label, hit);
}

export function newSymbol(
  fx: number,
  fy: number,
  symbolId: string,
  hit: HitFigure,
): SymbolAnnotation {
  const symbol: SymbolAnnotation = {
    id: newAnnoId(),
    kind: "symbol",
    z: Z_SYMBOL,
    symbolId,
    x: fx,
    y: fy,
    sizePx: hit.figure.globalStyle.symbols.newSizePx,
    rotationDeg: 0,
  };
  return bound(symbol, hit);
}

/**
 * The length that a new bar gets: the chosen one if the picture is as wide,
 * otherwise a round one that fits it. Null when the panel's image has no scale.
 */
export function newBarLength(
  panelId: string,
  { lengthValue, lengthUnit }: NewBarLength,
  hit: HitFigure,
): BarLength | null {
  const ctx = imageContextOf(panelId, hit);
  if (ctx === null) return null;
  const { panelRect, image } = ctx;
  const { transform } = ctx.panel;
  const fitting = fittingLength(panelRect, transform, image, lengthUnit);
  if (fitting === null || lengthValue === null) return fitting;
  const chosen = { lengthValue, lengthUnit };
  return isBarTooLong(chosen, panelRect, transform, image) ? fitting : chosen;
}

// Where a bar goes when its corner is taken: beside it first, then across.
const OTHER_CORNERS: Record<Corner, readonly Corner[]> = {
  br: ["bl", "tr", "tl"],
  bl: ["br", "tl", "tr"],
  tr: ["tl", "br", "bl"],
  tl: ["tr", "bl", "br"],
};

/** The first corner without another bar or the panel's letter, if there is one. */
function freeCorner(
  panelId: string,
  wanted: Corner,
  { annotations, globalStyle, letterOverrides }: HitFigure["figure"],
): Corner {
  const letter = letterLook(globalStyle, letterOverrides?.[panelId]);
  const taken = new Set(
    annotations.flatMap((a) =>
      a.kind === "scalebar" && a.panelId === panelId
        ? [scaleBarLook(globalStyle, a).corner]
        : [],
    ),
  );
  const free = [wanted, ...OTHER_CORNERS[wanted]].filter((c) => !taken.has(c));
  // The wanted corner may have the letter in it: that was the user's choice.
  if (free[0] === wanted) return wanted;
  const besideLetter = free.find((c) => !letter.enabled || c !== letter.corner);
  return besideLetter ?? free[0] ?? wanted;
}

/**
 * Bound to the image as well as the panel: the calibration is the image's. It
 * follows the figure's corner unless another bar is there (one place for
 * settings, design D11).
 * `length` is what the user typed for this bar. Null when the panel has no
 * image, or one without a scale and no length was given.
 */
export function newScaleBar(
  panelId: string,
  wanted: NewBarLength,
  hit: HitFigure,
  length: BarLength | null = newBarLength(panelId, wanted, hit),
): ScaleBarAnnotation | null {
  const imageId = imageContextOf(panelId, hit)?.imageId;
  if (imageId === undefined || length === null) return null;
  const { figure } = hit;
  const shared = figure.globalStyle.scalebar.corner;
  const corner = freeCorner(panelId, shared, figure);
  return {
    id: newAnnoId(),
    kind: "scalebar",
    z: Z_SCALEBAR,
    panelId,
    imageId,
    ...length,
    ...(corner !== shared ? { style: { corner } } : {}),
  };
}

/**
 * The patch that moves an annotation by `(dx, dy)` figure px, and binds it to
 * what it is now on. Null for a scale bar, which has a corner instead of a point
 * (`nearestCorner`).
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
    ...none,
    ...bindingOf({ ...a, x, y }, hit),
  } as Partial<PointAnnotation>;
}

/**
 * One press of an arrow key. A scale bar goes to the corner in that direction,
 * but not together with others, as in a drag.
 */
export function nudgePatch(
  a: UserAnno,
  dx: number,
  dy: number,
  hit: HitFigure,
  isAlone: boolean,
): Partial<Annotation> | null {
  if (a.kind !== "scalebar") return movePatch(a, dx, dy, hit);
  if (!isAlone) return null;
  const now = scaleBarLook(hit.figure.globalStyle, a).corner;
  const isTop = dy === 0 ? now.startsWith("t") : dy < 0;
  const isLeft = dx === 0 ? now.endsWith("l") : dx < 0;
  const corner = `${isTop ? "t" : "b"}${isLeft ? "l" : "r"}` as const;
  return corner === now ? null : { style: { ...a.style, corner } };
}

function movedCopy(
  a: PointAnnotation,
  [dx, dy]: readonly [number, number],
  hit: HitFigure,
): PointAnnotation {
  const { imageId: _image, panelId: _panel, anchor: _anchor, ...rest } = a;
  return bound({ ...rest, x: a.x + dx, y: a.y + dy }, hit);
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
