/**
 * M6 annotation render pass. Called by `drawFigure` after the panel pass.
 * Implements `letter`, `text`, and `box` in Task 5; `symbol` and `scalebar`
 * land in Task 6.
 *
 * Conventions:
 *  - All coordinates are in figure-canvas px (top-left origin).
 *  - Letters use the canvas default `textBaseline = "alphabetic"` so the
 *    on-screen y-coord aligns with the visual *baseline* — the corner-anchor
 *    math drops `+ sizePx` for top corners so the visible top sits at
 *    `panel.y + paddingPx`.
 *  - Text annotations use `textBaseline = "top"` because the spec
 *    explicitly anchors at the top-left of the text box.
 *  - 1pt = 1px in M6 (no DPI scaling). Task 9 introduces the export-DPI
 *    multiplier.
 *
 * `drawAnnotations` MUST NOT mutate the figure or its annotations.
 */

import type {
  Figure,
  HardCodedPanel,
  ResolvedAnnotation,
} from "../model/types";
import type {
  LetterAnnotation,
  TextAnnotation,
  SymbolAnnotation,
  ScaleBarAnnotation,
  StrokeStyle,
} from "../model/annotations";
import type { LetterStyle } from "../model/global-style";
import type { ImagePoolItem } from "../model/pool";
import type { PanelRect } from "./coords";
import type { DrawCtx } from "./draw-figure";
import { placeScaleBar } from "./scalebar";
import { lineHeight, textLines } from "./text-lines";
import { SYMBOL_LIBRARY_BY_ID } from "../symbols/library";

export interface AnnotationDrawDeps {
  /** Index of panel rect by panel id (matches figure.panels order). */
  panelRectsById: Map<string, PanelRect>;
  /** Index of panel by panel id, for O(1) lookup of transform + image id. */
  panelsById: Map<string, HardCodedPanel>;
  /** Pool items keyed by image id, for a scale bar's calibration and the
   *  original's dimensions. */
  imagesById: Map<string, ImagePoolItem>;
}

export function drawAnnotations(
  ctx: DrawCtx,
  figure: Figure,
  deps: AnnotationDrawDeps,
): void {
  // Stable sort by z; ties broken by array order. Spread to avoid mutating
  // figure.annotations (Array.prototype.sort is in-place).
  const sorted = [...figure.annotations].sort((a, b) => a.z - b.z);
  for (const a of sorted) {
    switch (a.kind) {
      case "letter":
        drawLetter(ctx, a, figure, deps);
        break;
      case "text":
        drawText(ctx, a, deps);
        break;
      case "symbol":
        drawSymbol(ctx, a);
        break;
      case "scalebar":
        drawScaleBar(ctx, a, figure, deps);
        break;
      default: {
        // Exhaustiveness check: adding a new annotation kind to
        // `ResolvedAnnotation` (or removing the symbol/scalebar cases
        // above) will trigger a compile error here.
        const _exhaustive: never = a;
        void _exhaustive;
        break;
      }
    }
  }
}

function fontString(opts: {
  bold?: boolean;
  italic?: boolean;
  sizePx: number;
  family: string;
}): string {
  const parts: string[] = [];
  if (opts.italic) parts.push("italic");
  if (opts.bold) parts.push("bold");
  parts.push(`${opts.sizePx}px`);
  parts.push(opts.family);
  return parts.join(" ");
}

/**
 * Halo stroke width in figure-px. The editor and export contexts are already
 * transformed (`ctx.scale(dpr)` / the export's own scale) before the draw
 * pass, so a constant figure-px width scales to device-px for free — the
 * outline stays ~1.5 px relative to the glyph at any output size.
 */
const HALO_WIDTH_PX = 1.5;

/**
 * Relative luminance of a "#RRGGBB(AA)" color in 0..1 (Rec. 601 weights,
 * gamma ignored — we only need a light/dark split, not perceptual accuracy).
 * Non-hex or malformed input is treated as mid-gray so a stray value still
 * gets a usable halo rather than throwing in the render loop.
 */
function fillLuminance(color: string): number {
  const m = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/.exec(color);
  if (m === null || m[1] === undefined) return 0.5;
  const hex = m[1];
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function haloColor(fill: string): string {
  return fillLuminance(fill) >= 0.5 ? "#000000" : "#FFFFFF";
}

/**
 * Paint a contrasting outline behind a glyph run so it reads on any
 * background: black halo under light fills, white under dark fills. Must be
 * called with the same `font`/baseline/align state and at the same (x, y) as
 * the subsequent `fillText`. Restores the caller's `lineJoin` afterward so
 * halo state never leaks into later draws (symbol dashes, etc.).
 */
function drawHalo(
  ctx: DrawCtx,
  text: string,
  x: number,
  y: number,
  fill: string,
): void {
  const prevJoin = ctx.lineJoin;
  const prevWidth = ctx.lineWidth;
  ctx.strokeStyle = haloColor(fill);
  ctx.lineWidth = HALO_WIDTH_PX;
  ctx.lineJoin = "round";
  ctx.strokeText(text, x, y);
  ctx.lineJoin = prevJoin;
  ctx.lineWidth = prevWidth;
}

function drawLetter(
  ctx: DrawCtx,
  letter: LetterAnnotation,
  figure: Figure,
  deps: AnnotationDrawDeps,
): void {
  // Per-letter style merge (spec 08): the global style is the base; the
  // override's `style` patch wins per-field. Layout-bearing fields (corner,
  // paddingPx, enabled) are NOT overridable per-letter — they belong to the
  // figure's letter system, not to one label.
  const baseStyle: LetterStyle = figure.globalStyle.letters;
  // Render-time check so toggling `enabled` doesn't require a re-derive.
  if (!baseStyle.enabled) return;

  const overridePatch = figure.letterOverrides?.[letter.panelId]?.style;
  const style: LetterStyle = mergeLetterStyle(baseStyle, overridePatch);

  const rect = deps.panelRectsById.get(letter.panelId);
  // Orphaned letter (panel was removed but annotation lingers): skip.
  if (rect === undefined) return;

  // M6: 1pt = 1px in the editor. Task 9 introduces the export-DPI multiplier.
  const sizePx = style.sizePt;
  ctx.font = fontString({
    bold: style.bold,
    italic: style.italic,
    sizePx,
    family: style.font,
  });
  // Use canvas-default alphabetic baseline; the corner-anchor math below
  // adds `sizePx` for top corners so the visible top sits at
  // `rect.y + paddingPx`. This matches the plan's spec test.
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  // Measure once for right-anchored corners.
  const textWidth = ctx.measureText(letter.text).width;

  let x: number;
  let y: number;
  const corner = style.corner;
  switch (corner) {
    case "tl":
      x = rect.x + style.paddingPx;
      y = rect.y + style.paddingPx + sizePx;
      break;
    case "tr":
      x = rect.x + rect.w - style.paddingPx - textWidth;
      y = rect.y + style.paddingPx + sizePx;
      break;
    case "bl":
      x = rect.x + style.paddingPx;
      y = rect.y + rect.h - style.paddingPx;
      break;
    case "br":
      x = rect.x + rect.w - style.paddingPx - textWidth;
      y = rect.y + rect.h - style.paddingPx;
      break;
    default: {
      // Exhaustiveness check: extending `Corner` (e.g. with "center") will
      // surface here as a compile error until the renderer is updated.
      const _exhaustive: never = corner;
      void _exhaustive;
      return;
    }
  }

  if (style.bgColor !== undefined) {
    // Pad the background a touch so glyphs don't touch the edge. Top of the
    // text sits at `y - sizePx` (alphabetic baseline → visible top).
    const padX = 2;
    const padY = 1;
    ctx.fillStyle = style.bgColor;
    ctx.fillRect(
      x - padX,
      y - sizePx - padY,
      textWidth + padX * 2,
      sizePx + padY * 2,
    );
  }

  if (style.halo === true) {
    drawHalo(ctx, letter.text, x, y, style.color);
  }
  ctx.fillStyle = style.color;
  ctx.fillText(letter.text, x, y);
}

function drawText(
  ctx: DrawCtx,
  t: TextAnnotation,
  deps: AnnotationDrawDeps,
): void {
  // If the text is anchored to a panel, that panel must still resolve.
  // Figure-global text (panelId undefined) draws unconditionally.
  if (t.panelId !== undefined && !deps.panelRectsById.has(t.panelId)) return;

  // 1pt = 1px in M6.
  const sizePx = t.sizePt;
  ctx.font = fontString({
    bold: t.bold,
    italic: t.italic,
    sizePx,
    family: t.font,
  });
  // Spec: "Anchored at the text's top-left." So (x, y) is the visible top-left.
  ctx.textBaseline = "top";
  ctx.textAlign = "left";

  const lines = textLines(t.text).map((text, i) => ({
    text,
    y: t.y + i * lineHeight(sizePx),
  }));

  if (t.bgColor !== undefined) {
    const padX = 2;
    const padY = 1;
    const textWidth = Math.max(
      ...lines.map(({ text }) => ctx.measureText(text).width),
    );
    const textHeight = (lines.length - 1) * lineHeight(sizePx) + sizePx;
    ctx.fillStyle = t.bgColor;
    ctx.fillRect(
      t.x - padX,
      t.y - padY,
      textWidth + padX * 2,
      textHeight + padY * 2,
    );
  }

  if (t.halo === true) {
    // All before the first fill, or a line's halo would cover the descenders
    // of the line above it.
    for (const { text, y } of lines) drawHalo(ctx, text, t.x, y, t.color);
  }
  ctx.fillStyle = t.color;
  for (const { text, y } of lines) ctx.fillText(text, t.x, y);
}

function drawSymbol(ctx: DrawCtx, a: SymbolAnnotation): void {
  const def = SYMBOL_LIBRARY_BY_ID.get(a.symbolId);
  if (def === undefined) return;
  // Degenerate; would produce Infinity lineWidth for stroked symbols.
  if (a.sizePx <= 0) return;
  ctx.save();
  ctx.translate(a.x, a.y);
  ctx.rotate((a.rotationDeg * Math.PI) / 180);
  // Library viewport is 100×100 with center at (50,50). Scale to sizePx,
  // then translate by -50,-50 so the symbol's center sits where the user
  // placed it. Order matters: scale BEFORE the -50,-50 translate so the
  // offset is in the SAME local space as the path coordinates.
  const scale = a.sizePx / 100;
  ctx.scale(scale, scale);
  ctx.translate(-50, -50);
  const path = new Path2D(def.pathD);

  // Stroke-only geometries silently degrade if asked to fill — the picker
  // UI prevents this combo, but we don't want a broken render if a future
  // code path constructs an invalid annotation.
  const wantFill = a.fillMode === "filled" && def.geometry === "closed";
  const hasHalo = a.halo === true;
  if (hasHalo) {
    ctx.strokeStyle = haloColor(a.color);
    ctx.lineJoin = "round";
  }
  if (wantFill) {
    if (hasHalo) {
      ctx.lineWidth = HALO_WIDTH_PX / scale;
      ctx.stroke(path);
    }
    ctx.fillStyle = a.color;
    ctx.fill(path);
  } else {
    ctx.setLineDash(dashPatternFor(a.strokeStyle, a.strokeWidthPx, scale));
    // A width of 0 draws no line, so there is nothing to set off.
    if (hasHalo && a.strokeWidthPx > 0) {
      ctx.lineWidth = (a.strokeWidthPx + HALO_WIDTH_PX) / scale;
      ctx.stroke(path);
    }
    ctx.strokeStyle = a.color;
    // Keep on-screen stroke width constant in figure-px regardless of sizePx.
    ctx.lineWidth = a.strokeWidthPx / scale;
    ctx.stroke(path);
    // Reset so we don't leak dash state to subsequent draws.
    ctx.setLineDash([]);
  }
  ctx.restore();
}

/**
 * Dash pattern in figure-px (divided by `scale` so on-screen spacing is
 * constant regardless of sizePx — same trick we use for `lineWidth`). The
 * pattern is also proportional to `strokeWidthPx` so a thicker stroke gets
 * proportionally longer dashes (avoids the "fat dotted line that looks
 * solid" failure mode).
 */
function dashPatternFor(
  style: StrokeStyle,
  strokeWidthPx: number,
  scale: number,
): number[] {
  switch (style) {
    case "solid":
      return [];
    case "dashed":
      return [(8 * strokeWidthPx) / scale, (4 * strokeWidthPx) / scale];
    case "dotted":
      return [(1.5 * strokeWidthPx) / scale, (3 * strokeWidthPx) / scale];
  }
}

function drawScaleBar(
  ctx: DrawCtx,
  s: ScaleBarAnnotation & { resolvedPanelId: string },
  figure: Figure,
  deps: AnnotationDrawDeps,
): void {
  const panelRect = deps.panelRectsById.get(s.resolvedPanelId);
  if (panelRect === undefined) return;

  // Locate the underlying panel for transform + image id (O(1) via index).
  const panel = deps.panelsById.get(s.resolvedPanelId);
  if (panel === undefined || panel.kind !== "image") return;

  const image = deps.imagesById.get(panel.imageId);
  if (image === undefined) return;

  const style = figure.globalStyle.scalebar;
  ctx.font = `${style.sizePt}px ${style.font}`;
  const placed = placeScaleBar(
    s,
    style,
    panelRect,
    panel.transform,
    image,
    (text) => ctx.measureText(text).width,
  );
  if (placed === null) return;
  const { rect, label } = placed;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";

  if (style.halo === true) {
    // Both before the first fill, or the label's halo would lie on the bar.
    ctx.strokeStyle = haloColor(style.barColor);
    ctx.lineWidth = HALO_WIDTH_PX;
    ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
    if (label !== null) {
      drawHalo(ctx, label.text, label.x, label.y, style.color);
    }
  }
  ctx.fillStyle = style.barColor;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  if (label === null) return;
  ctx.fillStyle = style.color;
  ctx.fillText(label.text, label.x, label.y);
}

/**
 * Merge a per-letter style override patch over the figure's global letter
 * style. Layout fields (`enabled`, `corner`, `paddingPx`) are intentionally
 * NOT overridable per-letter and always come from the global style — keeps
 * letter placement consistent across the figure even when a single letter
 * customizes its appearance.
 */
function mergeLetterStyle(
  base: LetterStyle,
  patch:
    | Partial<{
        color: string;
        bgColor: string;
        font: string;
        sizePt: number;
        bold: boolean;
        italic: boolean;
      }>
    | undefined,
): LetterStyle {
  if (patch === undefined) return base;
  const out: LetterStyle = { ...base };
  if (patch.color !== undefined) out.color = patch.color;
  if (patch.bgColor !== undefined) out.bgColor = patch.bgColor;
  if (patch.font !== undefined) out.font = patch.font;
  if (patch.sizePt !== undefined) out.sizePt = patch.sizePt;
  if (patch.bold !== undefined) out.bold = patch.bold;
  if (patch.italic !== undefined) out.italic = patch.italic;
  return out;
}

// Re-export ResolvedAnnotation in case future callers want the union here.
export type { ResolvedAnnotation };
