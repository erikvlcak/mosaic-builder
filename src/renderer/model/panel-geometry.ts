/**
 * Where a panel lies in the figure, and where its image lies in the panel. It
 * is in `model/` because the reducer moves the annotations of an image with it
 * (relocate-anno.ts), and main and preload compile the reducer but not
 * `render/`. `render/coords.ts` passes all of it on to the drawing code, so
 * that there is one copy.
 */

import type { ImageAnchor } from "./annotations";
import { rectsFromUniform, uniformLayoutFor } from "./grid-layout";
import type { FitMode, Panel, PanelTransform, Rotation } from "./panels";
import type { FigureGrid } from "./types";

export interface PanelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function rectContains(r: PanelRect, fx: number, fy: number): boolean {
  return fx >= r.x && fx <= r.x + r.w && fy >= r.y && fy <= r.y + r.h;
}

/**
 * Rects by panel id. A uniform layout places the panels by its row and column
 * weights; a free one holds the rects itself, and one could be missing.
 */
export function computePanelRectMap(
  grid: Pick<
    FigureGrid,
    "rows" | "cols" | "gutterPx" | "outerGutter" | "layout"
  >,
  panels: readonly Panel[],
  widthPx: number,
  heightPx: number,
): Readonly<Record<string, PanelRect>> {
  const { rows, cols, gutterPx } = grid;
  // Spec 11: grid.layout selects the regime. Defaulting to a uniform layout
  // with equal weights keeps pre-spec-11 hand-built test fixtures working
  // without modification.
  const layout = grid.layout ?? uniformLayoutFor(rows, cols);
  if (layout.kind === "free") return layout.rects;
  return rectsFromUniform({
    widthPx,
    heightPx,
    rows,
    cols,
    gutterPx,
    outerGutter: grid.outerGutter ?? true,
    colWeights: layout.colWeights,
    rowWeights: layout.rowWeights,
    panels,
  });
}

/** Image dimensions after a 90° rotation step (flips preserve aspect). */
export function rotatedImageDims(
  imgW: number,
  imgH: number,
  rotation: Rotation,
): { w: number; h: number } {
  return rotation === 90 || rotation === 270
    ? { w: imgH, h: imgW }
    : { w: imgW, h: imgH };
}

/**
 * Multiplier from source-image px to panel-local px before user zoom.
 * Returns a scalar for Contain/Cover (isotropic) and {sx, sy} for Stretch
 * (anisotropic). The shape difference forces consumers to handle Stretch
 * explicitly — exactly what Cover-clamp math wants.
 */
export function baseScale(
  panelW: number,
  panelH: number,
  rotImgW: number,
  rotImgH: number,
  fit: FitMode,
): number | { sx: number; sy: number } {
  if (fit === "contain") return Math.min(panelW / rotImgW, panelH / rotImgH);
  if (fit === "cover") return Math.max(panelW / rotImgW, panelH / rotImgH);
  // stretch — anisotropic; zoom is locked to 1 in the input layer.
  return { sx: panelW / rotImgW, sy: panelH / rotImgH };
}

/**
 * How far a placed image is stretched on each axis, zoom included. The canvas
 * and the export both take it from here, or the file would not match the
 * editor. Stretch ignores the zoom.
 */
export function placedScale(
  panelW: number,
  panelH: number,
  rotImgW: number,
  rotImgH: number,
  { fit, zoom }: PanelTransform,
): { sx: number; sy: number } {
  const base = baseScale(panelW, panelH, rotImgW, rotImgH, fit);
  if (typeof base !== "number") return base;
  return { sx: base * zoom, sy: base * zoom };
}

/**
 * Inverse of the panel transform: given a click in figure-canvas px,
 * return where on the SOURCE image (in source-px) that click landed.
 *
 * Returns null when the click resolves to coordinates outside the source
 * image (e.g. a Contain-mode letterbox click, or anywhere outside the
 * image's source bounds).
 *
 * Used by `imageAnchorAt`, which binds an annotation to the point of the image
 * below it.
 *
 * Derivation: the forward chain in `drawPanelImage` is
 *     ctx.translate(rect.cx, rect.cy);
 *     ctx.translate(t.panX, t.panY);
 *     ctx.scale(sx, sy);                  // from placedScale
 *     ctx.rotate(θ);                      // θ = rotation in radians
 *     ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
 *     ctx.translate(-imgW/2, -imgH/2);
 *     ctx.drawImage(bitmap, 0, 0, imgW, imgH);
 * So source (sx, sy) → figure (fx, fy) is built bottom-up. To invert,
 * undo steps top-to-bottom.
 */
export function figureToSource(
  panelRect: PanelRect,
  t: PanelTransform,
  imgW: number,
  imgH: number,
  fx: number,
  fy: number,
): { sx: number; sy: number } | null {
  // The transform pipeline operates on the cropped slice (size cw × ch,
  // origin at offX, offY in the source) as if it were the source. Inverting
  // here yields a slice-local point; we then add the crop offset to land
  // back in full-image source-px. When no crop, the math collapses to
  // (cw, ch) = (imgW, imgH) and zero offset — identical to pre-spec-09.
  const cw = t.crop !== undefined ? t.crop.w * imgW : imgW;
  const ch = t.crop !== undefined ? t.crop.h * imgH : imgH;
  const offX = t.crop !== undefined ? t.crop.x * imgW : 0;
  const offY = t.crop !== undefined ? t.crop.y * imgH : 0;

  // Step 1: translate origin to panel center, then undo user pan.
  let lx = fx - (panelRect.x + panelRect.w / 2) - t.panX;
  let ly = fy - (panelRect.y + panelRect.h / 2) - t.panY;

  // Step 2: divide by the placed scale.
  const rotImg = rotatedImageDims(cw, ch, t.rotation);
  const { sx: scaleX, sy: scaleY } = placedScale(
    panelRect.w,
    panelRect.h,
    rotImg.w,
    rotImg.h,
    t,
  );
  if (scaleX === 0 || scaleY === 0) return null;
  lx /= scaleX;
  ly /= scaleY;

  // Step 3: undo rotation by -θ. Note: in the forward chain rotation is
  // applied AFTER scale and BEFORE flip (reading top-to-bottom: scale,
  // rotate, flip). So when inverting top-to-bottom we undo flip first,
  // then rotation. But because each operation is its own inverse and we
  // applied them as composed operators, we must reverse in the OPPOSITE
  // ORDER: undo rotation, then undo flip. Wait — composed operators on a
  // point P go right-to-left: forward is T_pan * T_center * S * R * F * T_-half * P.
  // The inverse is T_+half * F⁻¹ * R⁻¹ * S⁻¹ * T_-center * T_-pan applied
  // to a figure-px point. Since T_-center and T_-pan and S⁻¹ are already
  // done above, the remaining steps in order are: rotate by -θ, then undo
  // flip, then translate by (+cw/2, +ch/2).
  const theta = (t.rotation * Math.PI) / 180;
  const cos = Math.cos(-theta);
  const sin = Math.sin(-theta);
  const rx = lx * cos - ly * sin;
  const ry = lx * sin + ly * cos;
  lx = rx;
  ly = ry;

  // Step 4: undo flip.
  if (t.flipH) lx = -lx;
  if (t.flipV) ly = -ly;

  // Step 5: translate to slice-top-left origin, then add crop offset to
  // land in full-image source-px.
  const sx = lx + cw / 2 + offX;
  const sy = ly + ch / 2 + offY;

  // Bounds-check: outside the source image (e.g. letterbox in Contain, or
  // outside the cropped slice when a crop is in effect — clicks past the
  // slice's edge still resolve to source-px outside the crop, which we
  // reject because they don't correspond to visible pixels).
  if (sx < 0 || sx > imgW || sy < 0 || sy > imgH) return null;
  if (t.crop !== undefined) {
    if (sx < offX || sx > offX + cw || sy < offY || sy > offY + ch) {
      return null;
    }
  }
  return { sx, sy };
}

/** What binds an annotation at a figure point to the image, or null beside it. */
export function imageAnchorAt(
  panelRect: PanelRect,
  t: PanelTransform,
  imgW: number,
  imgH: number,
  fx: number,
  fy: number,
): ImageAnchor | null {
  const at = figureToSource(panelRect, t, imgW, imgH, fx, fy);
  return at === null ? null : { imgU: at.sx / imgW, imgV: at.sy / imgH };
}

/**
 * Forward of `figureToSource`: given a point in source-image px, return
 * its position in figure-canvas px under the panel's current transform.
 * The point may legally land outside `panelRect` — Cover-mode pan or zoom
 * pushes parts of the image past the panel edge. Annotations are not clipped
 * to their panel, so one that is bound to such a part is drawn there too.
 *
 * Mirrors the forward chain in `drawPanelImage`:
 *     translate(rect.cx, rect.cy);
 *     translate(t.panX, t.panY);
 *     scale(sx, sy);                        // from placedScale
 *     rotate(θ);
 *     scale(flipH ? -1 : 1, flipV ? -1 : 1);
 *     translate(-imgW/2, -imgH/2);
 *     drawImage(bitmap, 0, 0, imgW, imgH);
 * Composed right-to-left on a source point P, so we walk the chain
 * from the rightmost operator (translate to image-center) outward.
 */
export function sourceToFigure(
  panelRect: PanelRect,
  t: PanelTransform,
  imgW: number,
  imgH: number,
  sx: number,
  sy: number,
): { fx: number; fy: number } {
  // The forward chain operates on the cropped slice. With no crop, cw/ch
  // equal imgW/imgH and offX/offY are zero — identical to pre-spec-09
  // behavior. With a crop, the source point is shifted into slice-local
  // coords and the slice dims feed the rotation + scale math.
  const cw = t.crop !== undefined ? t.crop.w * imgW : imgW;
  const ch = t.crop !== undefined ? t.crop.h * imgH : imgH;
  const offX = t.crop !== undefined ? t.crop.x * imgW : 0;
  const offY = t.crop !== undefined ? t.crop.y * imgH : 0;

  // Step 1: translate to slice-center origin (subtract crop offset first
  // to land in slice-local px, then center).
  let lx = sx - offX - cw / 2;
  let ly = sy - offY - ch / 2;

  // Step 2: apply flip.
  if (t.flipH) lx = -lx;
  if (t.flipV) ly = -ly;

  // Step 3: apply rotation by +θ.
  const theta = (t.rotation * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const rx = lx * cos - ly * sin;
  const ry = lx * sin + ly * cos;
  lx = rx;
  ly = ry;

  // Step 4: scale.
  const rotImg = rotatedImageDims(cw, ch, t.rotation);
  const { sx: scaleX, sy: scaleY } = placedScale(
    panelRect.w,
    panelRect.h,
    rotImg.w,
    rotImg.h,
    t,
  );
  lx *= scaleX;
  ly *= scaleY;

  // Step 5: translate by pan + panel center.
  const fx = lx + t.panX + panelRect.x + panelRect.w / 2;
  const fy = ly + t.panY + panelRect.y + panelRect.h / 2;
  return { fx, fy };
}
