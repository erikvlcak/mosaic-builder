import type { Corner } from "./global-style";

/**
 * Picker state for the Scalebar tool: defaults that pre-fill the click-to-
 * place popover, and the corner override applied to the new annotation.
 * Lives in `DocumentView`'s React state — not in `FigureState` — because it's
 * session-only UI state (not undoable, not serialized).
 *
 * Mirrors [[default-symbol-style]] and [[default-text-style]]. Note that
 * scalebar *visual* style (bar color, height, label font/size) lives in
 * `state.globalStyle.scalebar` — there is no per-annotation override for
 * those — so it intentionally does not appear here. Editing those goes
 * through STYLE ▸ Scale bar (`ScalebarStylePopover`).
 */
export interface DefaultScalebarStyle {
  /** Null until the user chooses one: each bar gets one that fits its image. */
  lengthValue: number | null;
  lengthUnit: "um" | "mm" | "px";
  /** Null until the user chooses one: a new bar goes where STYLE says. */
  cornerOverride: Corner | null;
}

export function initialDefaultScalebarStyle(): DefaultScalebarStyle {
  return {
    lengthValue: null,
    lengthUnit: "um",
    cornerOverride: null,
  };
}
