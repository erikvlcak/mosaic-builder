/**
 * What a new scale bar gets. Lives in `DocumentView`'s React state — not in
 * `FigureState` — because it's session-only UI state (not undoable, not
 * serialized). Its look and corner are the figure's (STYLE ▸ Scale bar).
 */
export interface DefaultScalebarStyle {
  /** Null until the user types one: each bar gets one that fits its image. */
  lengthValue: number | null;
  lengthUnit: "um" | "mm" | "px";
}

export function initialDefaultScalebarStyle(): DefaultScalebarStyle {
  return { lengthValue: null, lengthUnit: "um" };
}
