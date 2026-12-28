/**
 * Keeps what the user put on a picture on that spot of the picture, and what
 * they put beside it at its place in the panel. The reducer runs `followLabels`
 * after every action, so no action has to know which annotations it moves.
 */

import type { FigureState } from "./figure-state";
import { MIN_CANVAS_W, MIN_CANVAS_H } from "./figure-state";
import type {
  Annotation,
  ImageAnchor,
  SymbolAnnotation,
  TextAnnotation,
} from "./annotations";
import {
  computePanelRectMap,
  imageAnchorAt,
  rectContains,
  sourceToFigure,
  type PanelRect,
} from "./panel-geometry";
import type { GlobalAnnoStyle, TextStyle } from "./global-style";
import { textLook } from "./own-style";
import { panelCovers, type Panel, type PanelTransform } from "./panels";
import { textSize } from "./text-size";
import { SYMBOL_LIBRARY_BY_ID } from "../symbols/library";

/** A label: everything but a scale bar, which has a corner instead of a point. */
type Label = TextAnnotation | SymbolAnnotation;

interface Point {
  x: number;
  y: number;
}

/** All that decides where a point of an image is drawn. */
interface PlacedImage {
  panelId: string;
  rect: PanelRect;
  transform: PanelTransform;
  width: number;
  height: number;
}

type Rects = Readonly<Record<string, PanelRect>>;

export function followLabels(
  prev: FigureState,
  next: FigureState,
): FigureState {
  return followWords(prev, followImages(prev, followPanels(prev, next)));
}

/**
 * The points that can tie a label to what lies below it, the best one first. A
 * text's middle keeps it inside its picture when that is flipped. But one that
 * starts on a picture can have its middle beside it.
 */
export function tiePoints(a: Label, shared: GlobalAnnoStyle): Point[] {
  const middle = middleOf(a, shared);
  return a.kind === "symbol" ? [middle] : [middle, { x: a.x, y: a.y }];
}

function middleOf(a: Label, shared: GlobalAnnoStyle): Point {
  if (a.kind === "symbol") return { x: a.x, y: a.y };
  const { w, h } = textSize(a.text, textLook(shared, a));
  return { x: a.x + w / 2, y: a.y + h / 2 };
}

/**
 * `next` with what belongs to a panel at the same place in it, however large
 * the panel is now. A merge and an unmerge give their panels new ids: what is
 * bound to an image goes along with it, and what lies beside one stays where it
 * is, on the new panel. What was on any other panel that is gone goes with it,
 * or it would pile up in the .mosaic file, unseen. Without a `panelId`, an
 * annotation belongs to the figure and stays.
 */
function followPanels(prev: FigureState, next: FigureState): FigureState {
  if (sameGrid(prev, next)) return next;
  if (!next.annotations.some((a) => a.panelId !== undefined)) return next;

  const before = rectsOf(prev);
  const after = rectsOf(next);
  const shared = next.globalStyle;
  let changed = false;
  const annotations = next.annotations.flatMap((a): Annotation[] => {
    const was = prev.panels.find((p) => p.id === a.panelId);
    if (was === undefined) return [a];
    const isThere = next.panels.some((p) => p.id === was.id);
    let moved: Annotation | null = a;
    // A scale bar measures the image, also one that only names its panel.
    if (a.kind === "scalebar" || a.imageId !== undefined) {
      const heir = panelWithImage(next.panels, was.imageId);
      if (!isThere) moved = withPanel(a, heir);
    } else if (isThere) {
      moved = movedWithin(a, shared, before[was.id], after[was.id]);
    } else {
      const heir = successorOf(was, middleOf(a, shared), next.panels, after);
      moved = withPanel(a, heir);
    }
    if (moved !== a) changed = true;
    return moved === null ? [] : [moved];
  });
  return changed ? { ...next, annotations } : next;
}

function panelWithImage(
  panels: readonly Panel[],
  imageId: string | undefined,
): Panel | undefined {
  return imageId === undefined
    ? undefined
    : panels.find((p) => p.imageId === imageId);
}

/** The panel that took the place of one that a merge or an unmerge replaced. */
function successorOf(
  gone: Panel,
  at: Point,
  panels: readonly Panel[],
  rects: Rects,
): Panel | undefined {
  const heir = panels.find((p) => panelCovers(p, gone.row, gone.col));
  if (heir === undefined) return undefined;
  const below = panels.find((p) => {
    const rect = rects[p.id];
    return rect !== undefined && rectContains(rect, at.x, at.y);
  });
  return below ?? heir;
}

function withPanel<A extends Annotation>(
  a: A,
  panel: Panel | undefined,
): A | null {
  return panel === undefined ? null : { ...a, panelId: panel.id };
}

function movedWithin(
  a: Label,
  shared: GlobalAnnoStyle,
  was: PanelRect | undefined,
  is: PanelRect | undefined,
): Label {
  if (was === undefined || is === undefined || sameRect(was, is)) return a;
  if (was.w === 0 || was.h === 0) return a;
  const { x, y } = middleOf(a, shared);
  return movedBy(
    a,
    is.x + ((x - was.x) / was.w) * is.w - x,
    is.y + ((y - was.y) / was.h) * is.h - y,
  );
}

function movedBy(a: Label, dx: number, dy: number): Label {
  return dx === 0 && dy === 0 ? a : { ...a, x: a.x + dx, y: a.y + dy };
}

/**
 * `next` with the annotations of every image that it draws differently than
 * `prev` moved along, and those of an image it no longer shows dropped. A
 * picture that arrives in a panel gets the labels that lie on it. Returns
 * `next` itself when nothing changes.
 */
export function followImages(
  prev: FigureState,
  next: FigureState,
): FigureState {
  if (sameGrid(prev, next) && next.pool === prev.pool) return next;
  if (next.annotations.length === 0) return next;

  const before = placedImages(prev);
  const after = placedImages(next);
  const arrived = [...after].filter(([imageId, { panelId }]) => {
    // A new id is a merge or an unmerge: the image was there before.
    const hadPanel = prev.panels.some((p) => p.id === panelId);
    return hadPanel && before.get(imageId)?.panelId !== panelId;
  });
  let changed = false;
  const annotations = next.annotations.flatMap((a): Annotation[] => {
    const moved =
      a.imageId === undefined
        ? withArrived(a, next.globalStyle, arrived)
        : withImage(
            a,
            next.globalStyle,
            before.get(a.imageId),
            after.get(a.imageId),
          );
    if (moved !== a) changed = true;
    return moved === null ? [] : [moved];
  });
  return changed ? { ...next, annotations } : next;
}

function withArrived(
  a: Annotation,
  shared: GlobalAnnoStyle,
  arrived: readonly [string, PlacedImage][],
): Annotation {
  if (a.kind === "scalebar") return a;
  for (const [imageId, image] of arrived) {
    if (a.panelId !== undefined && a.panelId !== image.panelId) continue;
    const anchor = anchorOn(a, shared, image);
    if (anchor !== null) {
      return { ...a, imageId, panelId: image.panelId, anchor };
    }
  }
  return a;
}

function anchorOn(
  a: Label,
  shared: GlobalAnnoStyle,
  { rect, transform, width, height }: PlacedImage,
): ImageAnchor | null {
  for (const { x, y } of tiePoints(a, shared)) {
    if (!rectContains(rect, x, y)) continue;
    const anchor = imageAnchorAt(rect, transform, width, height, x, y);
    if (anchor !== null) return anchor;
  }
  return null;
}

/**
 * A text that says something else, or is written larger, has its middle
 * somewhere else, also when the font of all text changed (one place for
 * settings, design D14). One whose spot is out of view keeps it, so that it
 * stays out of view and comes back at its place: see `swingOf`.
 */
function followWords(prev: FigureState, next: FigureState): FigureState {
  const shared = next.globalStyle;
  if (
    next.annotations === prev.annotations &&
    sameFont(shared.text, prev.globalStyle.text)
  ) {
    return next;
  }
  const old = new Map(prev.annotations.map((a) => [a.id, a]));
  let images: Map<string, PlacedImage> | undefined;
  let hidden: ReadonlySet<string> | undefined;
  let changed = false;
  const annotations = next.annotations.map((a): Annotation => {
    const was = old.get(a.id);
    if (a.kind !== "text" || was?.kind !== "text") return a;
    if (a.imageId === undefined || a.anchor !== was.anchor) return a;
    const wasLook = textLook(prev.globalStyle, was);
    if (a.text === was.text && sameFont(textLook(shared, a), wasLook)) return a;
    hidden ??= labelsOutOfView(prev);
    if (hidden.has(a.id)) return a;
    images ??= placedImages(next);
    const image = images.get(a.imageId);
    const anchor = image === undefined ? null : anchorOn(a, shared, image);
    if (anchor === null) return a;
    changed = true;
    return { ...a, anchor };
  });
  return changed ? { ...next, annotations } : next;
}

function sameFont(a: TextStyle, b: TextStyle): boolean {
  return (
    a.font === b.font &&
    a.sizePt === b.sizePt &&
    a.bold === b.bold &&
    a.italic === b.italic
  );
}

/**
 * The labels whose spot isn't to be seen, because it is cropped away or framed
 * out of the panel. They aren't drawn: they would stand on another picture.
 */
export function labelsOutOfView(s: FigureState): ReadonlySet<string> {
  const out = new Set<string>();
  if (!s.annotations.some((a) => a.imageId !== undefined)) return out;
  const images = placedImages(s);
  for (const a of s.annotations) {
    if (a.kind === "scalebar" || a.anchor === undefined) continue;
    const image = images.get(a.imageId ?? "");
    if (image !== undefined && !isInView(a.anchor, image)) out.add(a.id);
  }
  return out;
}

/** How many of them each panel would show on its image, by panel id. */
export function hiddenLabelsByPanel(
  s: FigureState,
): ReadonlyMap<string, number> {
  const out = labelsOutOfView(s);
  const byImage = new Map<string | undefined, number>();
  for (const { id, imageId } of s.annotations) {
    if (out.has(id)) byImage.set(imageId, (byImage.get(imageId) ?? 0) + 1);
  }
  const counts = new Map<string, number>();
  for (const { id, imageId } of s.panels) {
    const count = byImage.get(imageId);
    if (count !== undefined) counts.set(id, count);
  }
  return counts;
}

function isInView(anchor: ImageAnchor, image: PlacedImage): boolean {
  const { rect, transform } = image;
  const { x, y, w, h } = transform.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  // A spot on the very edge must not come and go with rounding.
  const e = 1e-6;
  const at = pointAt(image, anchor.imgU, anchor.imgV);
  return (
    anchor.imgU >= x - e &&
    anchor.imgU <= x + w + e &&
    anchor.imgV >= y - e &&
    anchor.imgV <= y + h + e &&
    at.x >= rect.x - e &&
    at.x <= rect.x + rect.w + e &&
    at.y >= rect.y - e &&
    at.y <= rect.y + rect.h + e
  );
}

function rectsOf(s: FigureState): Rects {
  // In the editor's figure px, which annotations are stored in.
  return computePanelRectMap(s, s.panels, MIN_CANVAS_W, MIN_CANVAS_H);
}

function placedImages(s: FigureState): Map<string, PlacedImage> {
  const rects = rectsOf(s);
  const items = new Map(s.pool.map((item) => [item.id, item]));
  const out = new Map<string, PlacedImage>();
  for (const { id, imageId, transform } of s.panels) {
    if (imageId === undefined || transform === undefined) continue;
    const item = items.get(imageId);
    const rect = rects[id];
    if (item === undefined || rect === undefined) continue;
    const { width, height } = item;
    out.set(imageId, { panelId: id, rect, transform, width, height });
  }
  return out;
}

function sameGrid(a: FigureState, b: FigureState): boolean {
  return (
    a.panels === b.panels &&
    a.layout === b.layout &&
    a.gutterPx === b.gutterPx &&
    a.outerGutter === b.outerGutter
  );
}

function sameRect(a: PanelRect, b: PanelRect): boolean {
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}

function sameDrawing(a: PlacedImage, b: PlacedImage): boolean {
  return (
    a.panelId === b.panelId &&
    a.transform === b.transform &&
    a.width === b.width &&
    a.height === b.height &&
    sameRect(a.rect, b.rect)
  );
}

function pointAt(image: PlacedImage, u: number, v: number): Point {
  const { rect, transform, width, height } = image;
  const { fx, fy } = sourceToFigure(
    rect,
    transform,
    width,
    height,
    u * width,
    v * height,
  );
  return { x: fx, y: fy };
}

/**
 * The annotation of an image, which goes along by as much as its spot moves.
 * So how large a text is matters only in `swingOf`. Null when the image is
 * gone.
 */
function withImage(
  a: Annotation,
  shared: GlobalAnnoStyle,
  was: PlacedImage | undefined,
  is: PlacedImage | undefined,
): Annotation | null {
  if (is === undefined) return was === undefined ? a : null;
  if (was !== undefined && sameDrawing(was, is)) return a;
  const { panelId } = is;
  if (a.kind === "scalebar") {
    return a.panelId === panelId ? a : { ...a, panelId };
  }
  if (was === undefined || a.anchor === undefined) return a;
  const { imgU, imgV } = a.anchor;
  const from = pointAt(was, imgU, imgV);
  const to = pointAt(is, imgU, imgV);
  const swing = swingOf(a, shared, from, was, is);
  const moved = movedBy(a, to.x - from.x + swing.x, to.y - from.y + swing.y);
  const turned = moved.kind === "symbol" ? withPicture(moved, was, is) : moved;
  return turned.panelId === panelId ? turned : { ...turned, panelId };
}

const NO_SWING: Point = { x: 0, y: 0 };

/**
 * What a flip or a turn of its picture adds to the way of a text's spot. The
 * spot is under the text's middle or its corner, except when `followWords`
 * left it alone: the text was written in another way while its spot was out of
 * view, or grew until neither point was on the picture. Its middle then goes
 * around the spot with the picture, or the text would end as far beside it on
 * the wrong side. A change that only moves or resizes the picture adds
 * nothing, so that a zoom back out ends at the place that the text had.
 */
function swingOf(
  a: Label,
  shared: GlobalAnnoStyle,
  spot: Point,
  was: PlacedImage,
  is: PlacedImage,
): Point {
  if (a.kind !== "text" || !isTurned(was, is)) return NO_SWING;
  const isTied = tiePoints(a, shared).some(
    ({ x, y }) => Math.hypot(x - spot.x, y - spot.y) < 0.01,
  );
  if (isTied) return NO_SWING;
  const middle = middleOf(a, shared);
  const toMiddle = { x: middle.x - spot.x, y: middle.y - spot.y };
  const { rotation, flipH, flipV } = was.transform;
  const transform = { ...is.transform, rotation, flipH, flipV };
  const turned = changeOf({ ...is, transform }, is)?.offset(toMiddle);
  if (turned === undefined) return NO_SWING;
  return { x: turned.x - toMiddle.x, y: turned.y - toMiddle.y };
}

function isTurned(
  { transform: was }: PlacedImage,
  { transform: is }: PlacedImage,
): boolean {
  return (
    was.rotation !== is.rotation ||
    was.flipH !== is.flipH ||
    was.flipV !== is.flipV
  );
}

/** Takes an offset on the picture as it was drawn to the same one now. */
interface Change {
  offset(p: Point): Point;
  /** Below 0 when the picture is mirrored. */
  area: number;
}

function changeOf(was: PlacedImage, is: PlacedImage): Change | null {
  const [a, b] = axesOf(was);
  const [c, d] = axesOf(is);
  const wasArea = a.x * b.y - a.y * b.x;
  const area = (c.x * d.y - c.y * d.x) / wasArea;
  if (!Number.isFinite(area) || area === 0) return null;
  return {
    area,
    offset: ({ x, y }) => {
      const u = (x * b.y - y * b.x) / wasArea;
      const v = (a.x * y - a.y * x) / wasArea;
      return { x: c.x * u + d.x * v, y: c.y * u + d.y * v };
    },
  };
}

/** The upper and the left edge of the whole picture, as drawn. */
function axesOf(image: PlacedImage): [Point, Point] {
  const zero = pointAt(image, 0, 0);
  const right = pointAt(image, 1, 0);
  const down = pointAt(image, 0, 1);
  return [
    { x: right.x - zero.x, y: right.y - zero.y },
    { x: down.x - zero.x, y: down.y - zero.y },
  ];
}

/**
 * A symbol grows, turns and flips with its picture. Both ends of an arrow stay
 * on their spots, also when the picture is stretched; any other shape covers as
 * much of the picture as before.
 */
function withPicture(
  a: SymbolAnnotation,
  was: PlacedImage,
  is: PlacedImage,
): SymbolAnnotation {
  const change = changeOf(was, is);
  if (change === null) return a;
  const def = SYMBOL_LIBRARY_BY_ID.get(a.symbolId);
  const angle = (a.rotationDeg * Math.PI) / 180;
  const along = change.offset({ x: Math.cos(angle), y: Math.sin(angle) });
  const isMirrored = change.area < 0;
  const growth =
    def?.isArrow === true
      ? Math.hypot(along.x, along.y)
      : Math.sqrt(Math.abs(change.area));
  // An arrow looks the same upside down, so its new direction says it all. The
  // others are mirrored left to right, which turns that direction around.
  const flips = isMirrored && def?.symmetry !== "upDown";
  const direction = (Math.atan2(along.y, along.x) * 180) / Math.PI;
  const turn = direction + (flips ? 180 : 0) - a.rotationDeg;
  const { mirrored = false, ...rest } = a;
  const isNowMirrored =
    flips && def?.symmetry === undefined ? !mirrored : mirrored;
  return {
    ...rest,
    sizePx: a.sizePx * growth,
    rotationDeg: turnedBy(a.rotationDeg, turn),
    ...(isNowMirrored ? { mirrored: true } : {}),
  };
}

/** A turn by nothing leaves an angle as the user typed it, such as -30. */
function turnedBy(deg: number, by: number): number {
  const full = (n: number): number => ((n % 360) + 360) % 360;
  const turn = full(Math.round(by * 1e6) / 1e6);
  return turn === 0 ? deg : full(deg + turn);
}
