/**
 * How the figure's letters, text, symbols and scale bars look. Every value is
 * there, so what an element doesn't set itself (own-style.ts) always has one
 * (one place for settings, design D9).
 */

import {
  DEFAULT_FILL_MODE,
  DEFAULT_STROKE_STYLE,
  DEFAULT_SYMBOL_COLOR,
  DEFAULT_SYMBOL_STROKE,
} from "../symbols/library";
import type { FillMode, StrokeStyle } from "./annotations";
import { TRANSPARENT_HEX } from "./color";

export type Corner = "tl" | "tr" | "bl" | "br";

export interface LetterStyle {
  enabled: boolean;
  font: string;
  sizePt: number;
  color: string;
  /** `TRANSPARENT_HEX` for none. */
  bgColor: string;
  corner: Corner;
  paddingPx: number;
  bold: boolean;
  italic: boolean;
  /**
   * When true, paint a contrasting outline (halo) behind the glyphs so the
   * label stays legible on any background. The halo color is derived from the
   * fill luminance — no user knob.
   */
  halo: boolean;
}

export interface TextStyle {
  font: string;
  /** Points; converted to px via dpi at draw time (px = pt * dpi/72). */
  sizePt: number;
  bold: boolean;
  italic: boolean;
  /** "#RRGGBB" or "#RRGGBBAA". */
  color: string;
  /** Of the rect behind the words. `TRANSPARENT_HEX` for none. */
  bgColor: string;
  /** See `LetterStyle.halo`. */
  halo: boolean;
}

export interface SymbolStyle {
  /**
   * Fill vs outline. It is for all shapes, so the renderer outlines a
   * `geometry: "stroke-only"` one even if this is "filled".
   */
  fillMode: FillMode;
  /** Honoured only when `fillMode === "outlined"` (or geometry is stroke-only). */
  strokeStyle: StrokeStyle;
  /** Stroke width when outlined (or for stroke-only geometries). */
  strokeWidthPx: number;
  color: string;
  /** See `LetterStyle.halo`. */
  halo: boolean;
  /**
   * What a new symbol gets as its `sizePx`. It changes none that exists: they
   * grow with their pictures and are resized by dragging (one place for
   * settings, design D12).
   */
  newSizePx: number;
}

export interface ScaleBarStyle {
  font: string;
  sizePt: number;
  /** Of the bar and its label. */
  color: string;
  thicknessPx: number;
  corner: Corner;
  paddingPx: number;
  showLabel: boolean;
  /** For the bar and its label; see `LetterStyle.halo`. */
  halo: boolean;
}

export interface GlobalAnnoStyle {
  letters: LetterStyle;
  text: TextStyle;
  symbols: SymbolStyle;
  scalebar: ScaleBarStyle;
}

/**
 * Only what changes: several events can come between two renders, and the
 * second one must not take back the first.
 */
export type GlobalStylePatch = {
  [K in keyof GlobalAnnoStyle]?: Partial<GlobalAnnoStyle[K]>;
};

export const DEFAULT_GLOBAL_STYLE: GlobalAnnoStyle = Object.freeze({
  letters: Object.freeze({
    enabled: true,
    font: "Arial, Helvetica, sans-serif",
    sizePt: 12,
    // White + halo is legible on both dark micrographs and light plots. See
    // the UI/UX refresh spec (Phase 1 — annotation legibility).
    color: "#FFFFFF",
    bgColor: TRANSPARENT_HEX,
    corner: "tl",
    paddingPx: 6,
    bold: true,
    italic: false,
    halo: true,
  }),
  text: Object.freeze({
    font: "Arial, Helvetica, sans-serif",
    sizePt: 12,
    bold: false,
    italic: false,
    color: "#000000",
    bgColor: TRANSPARENT_HEX,
    // Legible on dark micrographs out of the box (black glyph + white halo).
    halo: true,
  }),
  symbols: Object.freeze({
    fillMode: DEFAULT_FILL_MODE,
    strokeStyle: DEFAULT_STROKE_STYLE,
    strokeWidthPx: DEFAULT_SYMBOL_STROKE,
    color: DEFAULT_SYMBOL_COLOR,
    halo: true,
    newSizePx: 60,
  }),
  scalebar: Object.freeze({
    font: "Arial, Helvetica, sans-serif",
    sizePt: 10,
    color: "#FFFFFF",
    thicknessPx: 4,
    corner: "br",
    paddingPx: 8,
    showLabel: true,
    halo: true,
  }),
});
