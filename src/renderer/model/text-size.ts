/**
 * How large a text is drawn. In `model/` because the reducer ties a text to
 * its picture by the text's middle (relocate-anno.ts).
 */

export interface TextFont {
  bold: boolean;
  italic: boolean;
  /** In figure px. */
  sizePx: number;
  family: string;
}

interface Measuring {
  font: string;
  measureText(text: string): { width: number };
}

/**
 * The lines of a label. Canvas draws a newline as a space, so each line is
 * drawn on its own, and the hit rect has to count the same lines.
 */
export function textLines(text: string): string[] {
  return text.split("\n");
}

/** From the top of one line to the top of the next. */
export function lineHeight(sizePx: number): number {
  return sizePx * 1.2;
}

export function fontString({ bold, italic, sizePx, family }: TextFont): string {
  const parts: string[] = [];
  if (italic) parts.push("italic");
  if (bold) parts.push("bold");
  parts.push(`${sizePx}px`);
  parts.push(family);
  return parts.join(" ");
}

/** 1pt is 1px in the figure. A scale bar's label is always regular. */
export function fontOf(style: {
  font: string;
  sizePt: number;
  bold?: boolean;
  italic?: boolean;
}): TextFont {
  const { font: family, sizePt: sizePx, bold = false, italic = false } = style;
  return { family, sizePx, bold, italic };
}

let measuring: Measuring | null | undefined;

/** Main compiles this file too, without the types of the page. */
function measuringContext(): Measuring | null {
  if (measuring !== undefined) return measuring;
  const { OffscreenCanvas } = globalThis as {
    OffscreenCanvas?: new (
      width: number,
      height: number,
    ) => { getContext(kind: "2d"): Measuring | null };
  };
  measuring =
    OffscreenCanvas === undefined
      ? null
      : new OffscreenCanvas(1, 1).getContext("2d");
  return measuring;
}

/** Without a canvas, a character counts as 0.6 of the size wide. */
export function textWidth(text: string, font: TextFont): number {
  const ctx = measuringContext();
  if (ctx === null) return text.length * font.sizePx * 0.6;
  ctx.font = fontString(font);
  return ctx.measureText(text).width;
}

/** The size of a text annotation in figure px. `look` is its `textLook`. */
export function textSize(
  text: string,
  look: { font: string; sizePt: number; bold: boolean; italic: boolean },
): { w: number; h: number } {
  const lines = textLines(text);
  const font = fontOf(look);
  return {
    w: Math.max(...lines.map((line) => textWidth(line, font))),
    h: lines.length * lineHeight(look.sizePt),
  };
}
