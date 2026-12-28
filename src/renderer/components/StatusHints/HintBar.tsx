/**
 * The discoverability layer: a one-line, muted, non-interactive strip
 * under the canvas pane (Blender-style status hints). Pure function of
 * the current interaction state — a hint must never mention a gesture
 * that doesn't work in that state.
 */

import type { Framing } from "../../model/panel-interaction";
import { GLYPHS, type ShortcutGlyphs } from "../../platform/shortcuts";

export interface HintContext {
  spaceHeld: boolean;
  frameMode: boolean;
  /** The text of a new label. */
  typingLabel: boolean;
  toolArmed: boolean;
  /** A label is a text, a symbol or a scale bar. */
  selection:
    | "none"
    | "label"
    | "letter"
    | "placed-panel"
    | "empty-panel"
    | "hidden-panel";
  /** Of the selected picture. Without a selection, of any in the figure. */
  framing: Framing;
}

const FRAMING_HINTS: Record<Framing, string> = {
  possible: "Double-click to frame · ",
  stretched: "Stretch can't be framed, Fit and Fill can · ",
  impossible: "",
};

/**
 * Hints are running prose, so keys are spelled out as words — "Shift-click",
 * "Delete" — on every platform. Symbols belong in menus and tooltips, where a
 * lone `⌘Z` is conventional; inside a sentence they read as noise, and `⇧`/`⌫`
 * mean nothing to a Windows user. The one genuine platform difference is the
 * zoom modifier, which is why `glyphs` is still threaded through.
 *
 * `glyphs` is injected rather than read from the module constant so this stays
 * a pure projection of the interaction state — the table-driven tests assert
 * both platforms through the same entry point.
 */
export function hintFor(
  ctx: HintContext,
  glyphs: ShortcutGlyphs = GLYPHS,
): string {
  // `chord` keeps the modifier joined the native way: "⌘Scroll" vs "Ctrl+Scroll".
  const zoomChord = glyphs.chord(glyphs.mod, "Scroll");
  if (ctx.spaceHeld) return "Panning — release Space to return";
  if (ctx.typingLabel) {
    return "Enter places the text · Shift+Enter starts a new line · Esc cancels";
  }
  if (ctx.toolArmed) {
    return "Click to place · Shift-click to place several · Esc cancel";
  }
  if (ctx.frameMode) {
    return `Drag to position · ${zoomChord} to zoom · Arrows nudge · 0 reset · Right-click for actions · Esc done`;
  }
  if (ctx.selection === "label") {
    return "Drag to move · Double-click or right-click for its settings · Arrows nudge · Delete removes · Shift-click to select several";
  }
  if (ctx.selection === "letter") {
    return "Double-click or right-click for its settings · Shift-click to select several";
  }
  if (ctx.selection === "placed-panel") {
    return `Drag image to another panel to move or swap · ${FRAMING_HINTS[ctx.framing]}Right-click for actions · Delete removes · Shift-click panels to merge`;
  }
  if (ctx.selection === "empty-panel") {
    return "Drag an image from the left panel here · Click the center to browse · Right-click for actions · Shift-click panels to merge";
  }
  if (ctx.selection === "hidden-panel") {
    return "Drag an image from the left panel here · Right-click to show or delete the panel";
  }
  return `Click a panel to select · ${FRAMING_HINTS[ctx.framing]}Right-click for actions · Scroll to pan · ${zoomChord} to zoom`;
}

export function HintBar({ context }: { context: HintContext }): JSX.Element {
  const hint = hintFor(context);
  return (
    <div
      className="hint-bar"
      data-testid="hint-bar"
      aria-live="polite"
      // A narrow window cuts it short.
      title={hint}
    >
      {hint}
    </div>
  );
}
