import type { Panel } from "./panels";

/**
 * UI-layer state for which panel the user is interacting with.
 *
 * - `selected`: single-click. Solid accent outline + corner resize
 *   handles; drag picks up the image (HTML5 dnd); Delete unplaces.
 * - `editing`: Frame mode (double-click or Enter). Scroll/drag/keys
 *   retarget onto the panel's image, position-independently — see
 *   interaction/useFrameGestures. (The literal stays "editing" to limit
 *   churn; the UI calls this "Framing".)
 * - `null`: nothing.
 *
 * Lives outside FigureState because it is UI-only (not part of undo/redo
 * history, not serialized to .mosaic files).
 */
export type PanelInteraction =
  | { mode: "selected"; panelId: string }
  | { mode: "editing"; panelId: string }
  | null;

/** Whether a panel's picture can be moved and zoomed in it (Frame mode). */
export type Framing = "possible" | "stretched" | "impossible";

/**
 * @param hasPicture Whether the picture itself is there. One that is loading,
 *   unreadable or missing leaves nothing to frame.
 */
export function framingOf(panel: Panel, hasPicture: boolean): Framing {
  if (panel.transform === undefined || !hasPicture) return "impossible";
  return panel.transform.fit === "stretch" ? "stretched" : "possible";
}

export function selectedIdOf(pi: PanelInteraction): string | null {
  return pi !== null && pi.mode === "selected" ? pi.panelId : null;
}

export function editingIdOf(pi: PanelInteraction): string | null {
  return pi !== null && pi.mode === "editing" ? pi.panelId : null;
}

export function focusedIdOf(pi: PanelInteraction): string | null {
  return pi !== null ? pi.panelId : null;
}

/**
 * Drop an `editing` (Frame mode) interaction to `selected` when the panel can
 * no longer be framed — its fit switched to Stretch, which has no framing
 * degrees of freedom, or its picture can't be read. Without this the panel is stuck in a zombie `editing`
 * state: Frame mode is visually gone (no frame target derives) but the
 * interaction still reads `editing`, so single-click no-ops (it treats the
 * panel as still-being-edited) and the user can't re-select or re-frame it.
 *
 * Returns the SAME reference when no change is needed, so callers can `===`
 * short-circuit a redundant setState.
 */
export function demoteEditingIfUnframable(
  pi: PanelInteraction,
  canFrame: boolean,
): PanelInteraction {
  if (pi === null || pi.mode !== "editing" || canFrame) return pi;
  return { mode: "selected", panelId: pi.panelId };
}
