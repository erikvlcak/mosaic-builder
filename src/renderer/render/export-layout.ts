import type { ExportLayout, PixelRect, Rgb } from "../../preload/api";
import type { ExportSize } from "../model/export-size";
import type { PanelTransform } from "../model/panels";
import type { ImagePoolItem } from "../model/pool";
import type { Figure, Hex } from "../model/types";
import {
  baseScale,
  computePanelRects,
  rotatedImageDims,
  type PanelRect,
} from "./coords";
import { PLACEHOLDER_FILL, PLACEHOLDER_STROKE } from "./draw-figure";
import { visibleImageDims } from "./scalebar";

/**
 * Says where each panel goes in the exported file. The numbers mirror
 * `drawPanelImage` and `drawPlaceholder`, so that the file matches the editor
 * (large images, design D10); only the resampling happens elsewhere.
 */
export function exportLayout(
  figure: Figure,
  pool: ReadonlyMap<string, ImagePoolItem>,
  size: ExportSize,
): ExportLayout {
  const rects = computePanelRects(figure);
  const panels: ExportLayout["panels"] = [];
  figure.panels.forEach((panel, i) => {
    const rect = rects[i];
    if (rect === undefined) return;
    if (panel.kind === "placeholder") {
      const border = wholePixels(rect, size);
      const inside = wholePixels(withoutBorder(rect), size);
      panels.push(
        { kind: "fill", clip: border, color: flattened(PLACEHOLDER_STROKE) },
        { kind: "fill", clip: inside, color: flattened(PLACEHOLDER_FILL) },
      );
      return;
    }
    const item = pool.get(panel.imageId);
    if (item === undefined) return;
    const { transform } = panel;
    panels.push({
      kind: "picture",
      filePath: item.filePath,
      mime: item.mime,
      clip: wholePixels(rect, size),
      target: targetRect(rect, transform, item, size.scale),
      crop: transform.crop ?? null,
      rotation: transform.rotation,
      flipH: transform.flipH,
      flipV: transform.flipV,
    });
  });
  return {
    width: size.width,
    height: size.height,
    base: flattened(figure.canvas.background, figure.grid.gutterColor),
    panels,
  };
}

/** The editor's border is 1 figure px wide. */
function withoutBorder({ x, y, w, h }: PanelRect): PanelRect {
  return {
    x: x + 1,
    y: y + 1,
    w: Math.max(0, w - 2),
    h: Math.max(0, h - 2),
  };
}

/**
 * Edges are rounded, not sizes: neighbours then meet without a gap. A free
 * layout can hold panels past any edge of the figure, where the file has no
 * pixels to write to.
 */
function wholePixels(rect: PanelRect, size: ExportSize): PixelRect {
  const x = pixelEdge(rect.x, size.scale, size.width);
  const y = pixelEdge(rect.y, size.scale, size.height);
  return {
    x,
    y,
    width: pixelEdge(rect.x + rect.w, size.scale, size.width) - x,
    height: pixelEdge(rect.y + rect.h, size.scale, size.height) - y,
  };
}

function pixelEdge(edge: number, scale: number, side: number): number {
  return Math.min(Math.max(0, Math.round(edge * scale)), side);
}

function targetRect(
  rect: PanelRect,
  t: PanelTransform,
  item: ImagePoolItem,
  scale: number,
): PixelRect {
  const visible = visibleImageDims(item, t.crop);
  const image = rotatedImageDims(visible.w, visible.h, t.rotation);
  const fit = baseScale(rect.w, rect.h, image.w, image.h, t.fit);
  // Stretch ignores the zoom, as on the canvas.
  const { sx, sy } =
    typeof fit === "number" ? { sx: fit * t.zoom, sy: fit * t.zoom } : fit;
  const w = image.w * sx;
  const h = image.h * sy;
  return {
    x: (rect.x + rect.w / 2 + t.panX - w / 2) * scale,
    y: (rect.y + rect.h / 2 + t.panY - h / 2) * scale,
    width: w * scale,
    height: h * scale,
  };
}

/** Paints the colours over white in order, because no exported file has alpha. */
function flattened(...colors: Hex[]): Rgb {
  let base = [255, 255, 255];
  for (const color of colors) {
    const alpha = color.length === 9 ? channel(color, 3) / 255 : 1;
    base = base.map(
      (under, i) => channel(color, i) * alpha + under * (1 - alpha),
    );
  }
  const [r = 0, g = 0, b = 0] = base.map(Math.round);
  return [r, g, b];
}

function channel(color: Hex, index: number): number {
  return parseInt(color.slice(1 + index * 2, 3 + index * 2), 16);
}
