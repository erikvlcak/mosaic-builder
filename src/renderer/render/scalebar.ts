import type { ScaleBarAnnotation } from "../model/annotations";
import type { Corner, ScaleBarStyle } from "../model/global-style";
import type { Calibration, ImagePoolItem } from "../model/pool";
import type { PanelCrop, PanelTransform } from "../model/panels";
import {
  effectivePanelScale,
  rotatedImageDims,
  type PanelRect,
} from "./coords";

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
 * where S = effective panel scale = zoom * baseScale_for_fit (rotated dims).
 *
 * - `imgW` × `imgH` is the visible part of the original (`visibleImageDims`):
 *   the panel fits the cropped slice, not the whole image.
 * - `lengthUnit` is normalised to µm (mm → ×1000) before multiplying.
 * - `lengthUnit === "px"` skips calibration entirely: barLengthFigurePx = lengthValue * S.
 * - Stretch fit uses min(panelW/imgW, panelH/imgH) as a defensive S — scale bars
 *   on stretched images are visually wrong by definition, but we still draw something.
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
  const S = effectivePanelScale(panelTransform, panelW, panelH, rw, rh);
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
 * Compute the {x, y, w, h} rect for the scale bar, anchored to a panel
 * corner with padding. The bar lies horizontally; its end (the side
 * closer to the corner) is exactly `paddingPx` from the panel edge.
 *
 * The rect's bottom edge ("br"/"bl") or top edge ("tr"/"tl") sits at the
 * padding line, leaving room for a label on the opposite side.
 */
export function scaleBarRect(
  corner: "tl" | "tr" | "bl" | "br",
  paddingPx: number,
  panelRect: PanelRect,
  barLengthPx: number,
  thicknessPx: number,
): { x: number; y: number; w: number; h: number } {
  switch (corner) {
    case "tl":
      return {
        x: panelRect.x + paddingPx,
        y: panelRect.y + paddingPx,
        w: barLengthPx,
        h: thicknessPx,
      };
    case "tr":
      return {
        x: panelRect.x + panelRect.w - paddingPx - barLengthPx,
        y: panelRect.y + paddingPx,
        w: barLengthPx,
        h: thicknessPx,
      };
    case "bl":
      return {
        x: panelRect.x + paddingPx,
        y: panelRect.y + panelRect.h - paddingPx - thicknessPx,
        w: barLengthPx,
        h: thicknessPx,
      };
    case "br":
      return {
        x: panelRect.x + panelRect.w - paddingPx - barLengthPx,
        y: panelRect.y + panelRect.h - paddingPx - thicknessPx,
        w: barLengthPx,
        h: thicknessPx,
      };
  }
}

export interface PlacedScaleBar {
  rect: PanelRect;
  corner: Corner;
  /** Null when labels are off. `x` is its center, `y` its baseline. */
  label: { text: string; x: number; y: number } | null;
}

/**
 * Where a scale bar and its label are drawn. The canvas and the bar's
 * clickable area both take it from here (right-click menu, design D25). Null
 * when nothing is drawn, for example without a calibration.
 */
export function placeScaleBar(
  bar: ScaleBarAnnotation,
  style: ScaleBarStyle,
  panelRect: PanelRect,
  transform: PanelTransform,
  image: ImagePoolItem,
): PlacedScaleBar | null {
  const visible = visibleImageDims(image, transform.crop);
  const barLength = scaleBarFigurePx(
    bar.lengthValue,
    bar.lengthUnit,
    image.calibration,
    transform,
    panelRect.w,
    panelRect.h,
    visible.w,
    visible.h,
  );
  if (barLength <= 0) return null;

  const corner = bar.cornerOverride ?? style.corner;
  const rect = scaleBarRect(
    corner,
    style.paddingPx,
    panelRect,
    barLength,
    style.thicknessPx,
  );
  if (!style.showLabel) return { rect, corner, label: null };

  // µm rendered as the literal U+00B5 micro sign.
  const unitGlyph = bar.lengthUnit === "um" ? "µm" : bar.lengthUnit;
  // Place the label on the side of the bar facing INTO the panel: above the
  // bar for bottom-anchored corners, below it for top-anchored ones. This
  // keeps the label inside the panel rather than spilling into the gutter.
  // M6: 1pt = 1px.
  const isTopCorner = corner === "tl" || corner === "tr";
  const label = {
    text: `${bar.lengthValue} ${unitGlyph}`,
    x: rect.x + rect.w / 2,
    y: isTopCorner ? rect.y + rect.h + 2 + style.sizePt : rect.y - 2,
  };
  return { rect, corner, label };
}
