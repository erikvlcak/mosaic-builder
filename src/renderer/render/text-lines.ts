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
