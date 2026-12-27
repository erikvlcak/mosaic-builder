import type { BarLength, ScaleBarAnnotation } from "../model/annotations";
import type { ScaleBarStyle } from "../model/global-style";
import type { Calibration, ImagePoolItem } from "../model/pool";
import type { PanelCrop, PanelTransform } from "../model/panels";
import { placedScale, rotatedImageDims, type PanelRect } from "./coords";

/**
 * The size, in source px, of the part of an image its panel shows. Pass the
 * pool item, never the loaded picture: that one may be a smaller copy, and
 * calibration is per px of the original (design D7).
 */
export function visibleImageDims(
  image: { width: number; height: number },
  crop: PanelCrop | undefined,
): { w: number; h: number } {
  return {
    w: image.width * (crop?.w ?? 1),
    h: image.height * (crop?.h ?? 1),
  };
}

/**
 * Compute the figure-pixel length of the scale bar.
 *
 *   barLengthFigurePx = lengthValue_in_µm * pixelsPerUnit_(src_px_per_µm) * S
 *
 * where S = how far the placed image is stretched horizontally, zoom included.
 *
 * - `imgW` × `imgH` is the visible part of the original (`visibleImageDims`):
 *   the panel fits the cropped slice, not the whole image.
 * - `lengthUnit` is normalised to µm (mm → ×1000) before multiplying.
 * - `lengthUnit === "px"` skips calibration entirely: barLengthFigurePx = lengthValue * S.
 * - With Stretch, S is the horizontal scale, because the bar is horizontal. It
 *   doesn't hold for vertical distances, which the tooltip of Stretch says.
 * - Returns 0 for malformed inputs (NaN/non-finite, negative length, missing
 *   calibration when one is required, or `calibration.unit === "px"` with a
 *   physical-length request — absolute pixel calibration cannot resolve µm).
 */
export function scaleBarFigurePx(
  lengthValue: number,
  lengthUnit: "um" | "mm" | "px",
  calibration: Calibration | undefined,
  panelTransform: PanelTransform,
  panelW: number,
  panelH: number,
  imgW: number,
  imgH: number,
): number {
  if (!Number.isFinite(lengthValue) || lengthValue < 0) return 0;
  if (
    !Number.isFinite(panelW) ||
    !Number.isFinite(panelH) ||
    !Number.isFinite(imgW) ||
    !Number.isFinite(imgH) ||
    panelW <= 0 ||
    panelH <= 0 ||
    imgW <= 0 ||
    imgH <= 0
  ) {
    return 0;
  }

  const { w: rw, h: rh } = rotatedImageDims(
    imgW,
    imgH,
    panelTransform.rotation,
  );
  const { sx: S } = placedScale(panelW, panelH, rw, rh, panelTransform);
  if (!Number.isFinite(S) || S < 0) return 0;

  if (lengthUnit === "px") {
    return lengthValue * S;
  }

  if (calibration === undefined) return 0;

  let srcPxPerUm: number;
  if (calibration.unit === "um") {
    srcPxPerUm = calibration.pixelsPerUnit;
  } else if (calibration.unit === "mm") {
    srcPxPerUm = calibration.pixelsPerUnit / 1000;
  } else {
    // calibration.unit === "px": absolute pixel calibration cannot resolve µm/mm.
    return 0;
  }

  if (!Number.isFinite(srcPxPerUm) || srcPxPerUm <= 0) return 0;

  const valueInUm = lengthUnit === "mm" ? lengthValue * 1000 : lengthValue;
  return valueInUm * srcPxPerUm * S;
}

/**
 * Compute the {x, y, w, h} rect for the scale bar, anchored to a corner of
 * `area` with padding. The bar lies horizontally; its end (the side
 * closer to the corner) is exactly `paddingPx` from the area's edge.
 *
 * The rect's bottom edge ("br"/"bl") or top edge ("tr"/"tl") sits at the
 * padding line, leaving room for a label on the opposite side.
 */
export function scaleBarRect(
  corner: "tl" | "tr" | "bl" | "br",
  paddingPx: number,
  area: PanelRect,
  barLengthPx: number,
  thicknessPx: number,
): { x: number; y: number; w: number; h: number } {
  switch (corner) {
    case "tl":
      return {
        x: area.x + paddingPx,
        y: area.y + paddingPx,
        w: barLengthPx,
        h: thicknessPx,
      };
    case "tr":
      return {
        x: area.x + area.w - paddingPx - barLengthPx,
        y: area.y + paddingPx,
        w: barLengthPx,
        h: thicknessPx,
      };
    case "bl":
      return {
        x: area.x + paddingPx,
        y: area.y + area.h - paddingPx - thicknessPx,
        w: barLengthPx,
        h: thicknessPx,
      };
    case "br":
      return {
        x: area.x + area.w - paddingPx - barLengthPx,
        y: area.y + area.h - paddingPx - thicknessPx,
        w: barLengthPx,
        h: thicknessPx,
      };
  }
}

type Picture = Pick<ImagePoolItem, "width" | "height" | "calibration">;

/** The part of the panel that shows its image, or null when it shows none. */
export function visiblePicture(
  panelRect: PanelRect,
  t: PanelTransform,
  image: Pick<ImagePoolItem, "width" | "height">,
): PanelRect | null {
  const visible = visibleImageDims(image, t.crop);
  const turned = rotatedImageDims(visible.w, visible.h, t.rotation);
  const { sx, sy } = placedScale(
    panelRect.w,
    panelRect.h,
    turned.w,
    turned.h,
    t,
  );
  const halfW = (turned.w * sx) / 2;
  const halfH = (turned.h * sy) / 2;
  const centerX = panelRect.x + panelRect.w / 2 + t.panX;
  const centerY = panelRect.y + panelRect.h / 2 + t.panY;
  const left = Math.max(panelRect.x, centerX - halfW);
  const top = Math.max(panelRect.y, centerY - halfH);
  const right = Math.min(panelRect.x + panelRect.w, centerX + halfW);
  const bottom = Math.min(panelRect.y + panelRect.h, centerY + halfH);
  if (!(right > left) || !(bottom > top)) return null;
  return { x: left, y: top, w: right - left, h: bottom - top };
}

function lengthPx(
  { lengthValue, lengthUnit }: BarLength,
  panelRect: PanelRect,
  t: PanelTransform,
  image: Picture,
): number {
  const visible = visibleImageDims(image, t.crop);
  return scaleBarFigurePx(
    lengthValue,
    lengthUnit,
    image.calibration,
    t,
    panelRect.w,
    panelRect.h,
    visible.w,
    visible.h,
  );
}

/**
 * A round length for a new bar: the longest of 1, 2, 5, 10, … that takes up to
 * a third of the picture. 1,000 µm and more are given in mm. Null when the
 * image has no scale, or isn't seen.
 */
export function fittingLength(
  panelRect: PanelRect,
  t: PanelTransform,
  image: Picture,
  unit: BarLength["lengthUnit"],
): BarLength | null {
  const inPx = unit === "px";
  const lengthUnit = inPx ? "px" : "um";
  const one = lengthPx({ lengthValue: 1, lengthUnit }, panelRect, t, image);
  const picture = visiblePicture(panelRect, t, image);
  if (one <= 0 || picture === null) return null;
  // A length that is round itself must not be missed by a rounding error.
  const longest = (picture.w / one / 3) * (1 + 1e-9);
  const power = Math.floor(Math.log10(longest));
  const digit = [5, 2, 1].find((d) => d * 10 ** power <= longest) ?? 1;
  const lengthValue = Number(`${digit}e${power}`);
  const length = { lengthValue, lengthUnit } as const;
  return !inPx && lengthValue >= 1000 ? withUnit(length, "mm") : length;
}

/**
 * Whether the bar is longer than the picture that the panel shows, so that it
 * can't be read. One that isn't drawn is never too long.
 */
export function isBarTooLong(
  length: BarLength,
  panelRect: PanelRect,
  t: PanelTransform,
  image: Picture,
): boolean {
  const picture = visiblePicture(panelRect, t, image);
  return (
    picture !== null &&
    lengthPx(length, panelRect, t, image) > picture.w + ROUNDING_PX
  );
}

const ROUNDING_PX = 1e-6;

/** Between the label and the bar or the edge of the picture. */
const LABEL_GAP_PX = 2;

/** The same length in another unit. A px has no fixed length: its number stays. */
export function withUnit(
  { lengthValue, lengthUnit: from }: BarLength,
  lengthUnit: BarLength["lengthUnit"],
): BarLength {
  if (from === lengthUnit || from === "px" || lengthUnit === "px") {
    return { lengthValue, lengthUnit };
  }
  const converted =
    lengthUnit === "mm" ? lengthValue / 1000 : lengthValue * 1000;
  // 0.07 mm would be 70.00000000000001 µm.
  return { lengthValue: Number(converted.toPrecision(12)), lengthUnit };
}

export function barLabel({ lengthValue, lengthUnit }: BarLength): string {
  // µm rendered as the literal U+00B5 micro sign.
  return `${lengthValue} ${lengthUnit === "um" ? "µm" : lengthUnit}`;
}

export interface PlacedScaleBar {
  rect: PanelRect;
  /** Null when labels are off. `x` is its center, `y` its baseline. */
  label: { text: string; x: number; y: number } | null;
}

/**
 * Where a scale bar and its label are drawn: on the picture that the panel
 * shows, not beside it, where nothing sets them off. The canvas and the bar's
 * clickable area both take it from here (right-click menu, design D25). Null
 * when nothing is drawn, for example without a calibration.
 */
export function placeScaleBar(
  bar: ScaleBarAnnotation,
  style: ScaleBarStyle,
  panelRect: PanelRect,
  transform: PanelTransform,
  image: ImagePoolItem,
  measure: (text: string) => number,
): PlacedScaleBar | null {
  const barLength = lengthPx(bar, panelRect, transform, image);
  const picture = visiblePicture(panelRect, transform, image);
  if (barLength <= 0 || picture === null) return null;

  const corner = bar.cornerOverride ?? style.corner;
  const atCorner = scaleBarRect(
    corner,
    style.paddingPx,
    picture,
    barLength,
    style.thicknessPx,
  );
  const rect = isBarTooLong(bar, panelRect, transform, image)
    ? atCorner
    : {
        ...atCorner,
        x:
          within(picture.x, picture.w, atCorner.x + barLength / 2, barLength) -
          barLength / 2,
      };
  if (!style.showLabel) return { rect, label: null };

  const text = barLabel(bar);
  // Place the label on the side of the bar facing INTO the panel: above the
  // bar for bottom-anchored corners, below it for top-anchored ones. This
  // keeps the label inside the panel rather than spilling into the gutter.
  // M6: 1pt = 1px.
  const isTopCorner = corner === "tl" || corner === "tr";
  const label = {
    text,
    x: within(
      picture.x,
      picture.w,
      rect.x + rect.w / 2,
      measure(text) + 2 * LABEL_GAP_PX,
    ),
    y: isTopCorner
      ? rect.y + rect.h + LABEL_GAP_PX + style.sizePt // The tail of the µ hangs below the line.
      : rect.y - LABEL_GAP_PX - style.sizePt / 4,
  };
  return { rect, label };
}

/** `center`, moved so that `size` lies in the extent, or in its middle. */
function within(
  start: number,
  extent: number,
  center: number,
  size: number,
): number {
  if (size >= extent) return start + extent / 2;
  const half = size / 2;
  return Math.min(Math.max(center, start + half), start + extent - half);
}
