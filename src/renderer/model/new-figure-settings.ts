import type { FigureState } from "./figure-state";

/**
 * What "Use for new figures" keeps for them: the five sections of Figure
 * settings (one place for settings, design D13). Nothing that is about one
 * figure only, such as its grid.
 */
export type NewFigureSettings = Pick<
  FigureState,
  "globalStyle" | "letterPattern" | "gutterPx" | "gutterColor" | "outerGutter"
>;

/** Those of a figure, which has more, without the rest of it. */
export function newFigureSettingsOf({
  globalStyle,
  letterPattern,
  gutterPx,
  gutterColor,
  outerGutter,
}: NewFigureSettings): NewFigureSettings {
  return { globalStyle, letterPattern, gutterPx, gutterColor, outerGutter };
}
