/** What the Text tool places. */
export interface DefaultTextStyle {
  font: string;
  sizePt: number;
  bold: boolean;
  italic: boolean;
  color: string;
  /** Undefined means transparent — same convention as `TextAnnotation.bgColor`. */
  bgColor?: string;
  /** Contrasting outline behind glyphs; see `TextAnnotation.halo`. */
  halo?: boolean;
}

export function initialDefaultTextStyle(): DefaultTextStyle {
  return {
    font: "Arial, Helvetica, sans-serif",
    sizePt: 12,
    bold: false,
    italic: false,
    color: "#000000",
    // Legible on dark micrographs out of the box (black glyph + white halo).
    halo: true,
  };
}
