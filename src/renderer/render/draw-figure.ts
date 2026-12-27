import type { Figure, HardCodedPanel } from "../model/types";
import type { PanelTransform } from "../model/panels";
import type { ImagePoolItem } from "../model/pool";
import type { ImageLoadStatus } from "../image/working-copy-store";
import {
  computePanelRects,
  placedScale,
  rotatedImageDims,
  type PanelRect,
} from "./coords";
import { drawAnnotations } from "./draw-annotations";

/**
 * Subset of CanvasRenderingContext2D / OffscreenCanvasRenderingContext2D
 * we depend on. Lets us unit-test with a recorder fake instead of a real
 * canvas, and lets one draw routine target both contexts at runtime.
 */
export interface DrawCtx {
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  fillRect(x: number, y: number, w: number, h: number): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number): void;
  /** Outline pass for text — used to paint a contrasting halo behind glyphs. */
  strokeText(text: string, x: number, y: number): void;
  measureText(text: string): { width: number };
  drawImage(
    img: CanvasImageSource,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void;
  /** 9-arg form: source sub-rect → destination rect. Used for non-destructive crop. */
  drawImage(
    img: CanvasImageSource,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void;
  save(): void;
  restore(): void;
  beginPath(): void;
  closePath(): void;
  rect(x: number, y: number, w: number, h: number): void;
  clip(): void;
  translate(x: number, y: number): void;
  scale(x: number, y: number): void;
  rotate(rad: number): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  stroke(path?: Path2D): void;
  fill(path?: Path2D): void;
  setLineDash(segments: number[]): void;
}

export const PLACEHOLDER_FILL = "#EEEEEE";
export const PLACEHOLDER_STROKE = "#CCCCCC";
// Each in several lengths, the longest first: a panel shows the first that fits.
const DRAG_HINTS = [
  "Drag an image here or click to browse",
  "Drag or click to add",
];
const LOADING_TEXTS = ["Loading…", "…"];
const UNREADABLE_TEXTS = ["Can't read this image", "Can't read", "!"];
const MISSING_TEXTS = ["(missing)", "!"];
const LABEL_FONT = "bold 24px system-ui, sans-serif";
const CAPTION_FONT = "13px system-ui, sans-serif";
const DRAG_HINT_MIN_H = 64;
/** What stays free on either side of such a text. */
const TEXT_MARGIN = 8;

// Dark-theme editor chrome for empty panels. Chrome only — never exported.
// A lifted charcoal reads as an empty slot against the dark surround without
// the glare a bright #EEEEEE panel would throw on a dark canvas.
const PLACEHOLDER_FILL_DARK = "#2A2F37";
const PLACEHOLDER_STROKE_DARK = "#3A414D";

export interface PlaceholderColors {
  fill: string;
  stroke: string;
  label: string;
  caption: string;
}

/** The texts are readable on their fill, at 4.5 : 1. */
export const PLACEHOLDER_COLORS: Record<"light" | "dark", PlaceholderColors> = {
  light: {
    fill: PLACEHOLDER_FILL,
    stroke: PLACEHOLDER_STROKE,
    label: "#666666",
    caption: "#666B73",
  },
  dark: {
    fill: PLACEHOLDER_FILL_DARK,
    stroke: PLACEHOLDER_STROKE_DARK,
    label: "#A6ADBA",
    caption: "#98A1AF",
  },
};

/**
 * Editor-only rendering hints. These affordances (e.g. the "Drag an image
 * here" caption on empty panels) MUST NOT appear in exports — exports are
 * figure content only, from `exportLayout` and `drawFigureOverlay`, which take
 * none.
 */
export interface DrawFigureOpts {
  /** Render editor-only affordances such as empty-panel drag captions. */
  editorHints?: boolean;
  /** Editor CHROME theme. Selects the empty-panel placeholder palette only —
   *  figure content (background, gutter, annotations) never reads this. */
  theme?: "light" | "dark";
  /** Why an image has no bitmap. Read only with `editorHints` on. */
  imageStatus?: ReadonlyMap<string, ImageLoadStatus>;
}

/**
 * @param pool Pool items by image id, for a scale bar's calibration and the
 *   original's dimensions: without its item a bar is not drawn. Default empty
 *   so callers that draw no scale bars don't need to plumb it through.
 * @param opts Editor-only rendering hints, all off by default.
 */
export function drawFigure(
  ctx: DrawCtx,
  figure: Figure,
  images: Map<string, ImageBitmap>,
  pool: Map<string, ImagePoolItem> = new Map(),
  opts: DrawFigureOpts = {},
): void {
  // 1. Canvas background. Anything not covered by gutter or panels shows
  //    this through (currently nothing — the gutter fills the entire canvas
  //    around the panels — but we paint it first as a defensive base layer
  //    so future features that introduce padding outside the gutter don't
  //    leave undefined-color regions).
  ctx.fillStyle = figure.canvas.background;
  ctx.fillRect(0, 0, figure.canvas.widthPx, figure.canvas.heightPx);

  // 2. Gutter. The gutter is "everything visible that isn't a panel" — the
  //    user-configurable gutterColor paints over the whole canvas, then
  //    panels are drawn on top, so what remains visible between panels is
  //    the gutter strips.
  ctx.fillStyle = figure.grid.gutterColor;
  ctx.fillRect(0, 0, figure.canvas.widthPx, figure.canvas.heightPx);

  // 3. Each panel.
  const rects = computePanelRects(figure);
  for (let i = 0; i < figure.panels.length; i++) {
    const panel = figure.panels[i];
    const rect = rects[i];
    if (panel === undefined || rect === undefined) continue;

    if (panel.kind === "image") {
      const bitmap = images.get(panel.imageId);
      if (bitmap !== undefined) {
        const original = pool.get(panel.imageId) ?? bitmap;
        drawPanelImage(ctx, bitmap, original, rect, panel.transform);
      } else {
        const notices = pictureNotices(panel.imageId, opts);
        const labels = notices.length === 0 ? MISSING_TEXTS : [];
        drawPlaceholder(ctx, rect, labels, notices, opts.theme);
      }
    } else {
      // Empty panel: invite a drag whenever we're in the editor. Shown even
      // with an empty pool so the very first run tells the user what to do.
      const hints =
        opts.editorHints === true && rect.h >= DRAG_HINT_MIN_H
          ? DRAG_HINTS
          : [];
      drawPlaceholder(ctx, rect, [panel.label], hints, opts.theme);
    }
  }

  // 4. Annotation pass.
  drawAnnotationLayer(ctx, figure, rects, pool);
}

/**
 * What an export adds on top of its panels: the annotations. Everything else
 * stays transparent. The panels are painted elsewhere, from `exportLayout`,
 * because their order matters where they overlap.
 */
export function drawFigureOverlay(
  ctx: DrawCtx,
  figure: Figure,
  pool: Map<string, ImagePoolItem>,
): void {
  drawAnnotationLayer(ctx, figure, computePanelRects(figure), pool);
}

function drawAnnotationLayer(
  ctx: DrawCtx,
  figure: Figure,
  rects: readonly PanelRect[],
  pool: Map<string, ImagePoolItem>,
): void {
  // Build the panel-id → rect AND panel-id → panel indexes from the panels
  // already laid out so annotations can anchor to their panel without
  // re-walking the grid math or re-scanning figure.panels per scale bar.
  const panelRectsById = new Map<string, PanelRect>();
  const panelsById = new Map<string, HardCodedPanel>();
  for (let i = 0; i < figure.panels.length; i++) {
    const p = figure.panels[i];
    const r = rects[i];
    if (p?.panelId !== undefined && r !== undefined) {
      panelRectsById.set(p.panelId, r);
      panelsById.set(p.panelId, p);
    }
  }
  drawAnnotations(ctx, figure, {
    panelRectsById,
    panelsById,
    imagesById: pool,
  });
}

/**
 * The crop, fit, pan, zoom, rotation and flip are worked out in the original's
 * pixels, as everywhere else. A working copy has whole pixels, so its sides
 * have a slightly other proportion, and by them a long image would be drawn
 * up to half a panel off the place it has in an exported file.
 */
export function drawPanelImage(
  ctx: DrawCtx,
  bitmap: ImageBitmap,
  original: { width: number; height: number },
  rect: PanelRect,
  t: PanelTransform,
): void {
  const crop = t.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const cw = crop.w * original.width;
  const ch = crop.h * original.height;

  ctx.save();
  // Clip to the panel rect so pan/zoom never bleed into the gutter.
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.w, rect.h);
  ctx.clip();

  // Move origin to panel center, then apply user pan (panel-local px,
  // post-rotation, pre-image-center translate).
  ctx.translate(rect.x + rect.w / 2, rect.y + rect.h / 2);
  ctx.translate(t.panX, t.panY);

  const { w: rw, h: rh } = rotatedImageDims(cw, ch, t.rotation);
  const scale = placedScale(rect.w, rect.h, rw, rh, t);
  ctx.scale(scale.sx, scale.sy);

  // Rotation in Stretch produces a useful 90°/270° anisotropic effect, so it
  // applies to every fit.
  if (t.rotation !== 0) {
    ctx.rotate((t.rotation * Math.PI) / 180);
  }
  if (t.flipH || t.flipV) {
    ctx.scale(t.flipH ? -1 : 1, t.flipV ? -1 : 1);
  }
  ctx.translate(-cw / 2, -ch / 2);

  ctx.drawImage(
    bitmap,
    crop.x * bitmap.width,
    crop.y * bitmap.height,
    crop.w * bitmap.width,
    crop.h * bitmap.height,
    0,
    0,
    cw,
    ch,
  );
  ctx.restore();
}

/** The first of `texts` that fits a width in the font that is set. */
function fittingText(
  ctx: DrawCtx,
  texts: readonly string[],
  width: number,
): string | undefined {
  const free = width - 2 * TEXT_MARGIN;
  return texts.find((text) => ctx.measureText(text).width <= free);
}

/** Without any, the picture is "(missing)". */
function pictureNotices(
  imageId: string,
  opts: DrawFigureOpts,
): readonly string[] {
  if (opts.editorHints !== true) return [];
  switch (opts.imageStatus?.get(imageId)) {
    case "loading":
      return LOADING_TEXTS;
    case "unreadable":
      return UNREADABLE_TEXTS;
    default:
      return [];
  }
}

function drawPlaceholder(
  ctx: DrawCtx,
  rect: PanelRect,
  labels: readonly string[],
  captions: readonly string[],
  theme: "light" | "dark" = "light",
): void {
  const colors = PLACEHOLDER_COLORS[theme];
  ctx.fillStyle = colors.fill;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  ctx.strokeStyle = colors.stroke;
  ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.w - 1, rect.h - 1);

  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  // `deriveFigure` gives every placeholder an EMPTY label — the visible A/B/C
  // comes from the letter-annotation layer, anchored top-left, not from here.
  // So in practice the caption is the only text drawn, and splitting the pair
  // around the center would leave it hanging 14px low inside the browse zone.
  // Only offset the two when a label is genuinely present ("(missing)", or a
  // hand-built fixture).
  ctx.font = CAPTION_FONT;
  const caption = fittingText(ctx, captions, rect.w);
  ctx.font = LABEL_FONT;
  const label = fittingText(ctx, labels, rect.w) ?? "";
  const pairs = caption !== undefined && label !== "";
  ctx.fillStyle = colors.label;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, cx, pairs ? cy - 14 : cy);

  if (caption !== undefined) {
    ctx.fillStyle = colors.caption;
    ctx.font = CAPTION_FONT;
    ctx.fillText(caption, cx, pairs ? cy + 14 : cy);
  }
}
