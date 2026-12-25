import type { FigureState } from "../model/figure-state";
import { sourcePanelOf } from "./dispatch-drop";
import type { DragPayload } from "./drag-payload";

export type DropPreview =
  | { valid: false }
  | {
      valid: true;
      // The image that would land in the hovered (target) panel.
      targetImageId: string;
      // For panel↔panel swaps where the source panel is currently occupied,
      // the source panel will receive the target's old image. `undefined` when
      // the target is empty.
      sourceGhost?: { panelId: string; imageId: string };
    };

// Mirrors dispatchDrop's accept/reject logic. Kept in lockstep with it via
// shared tests — if the drop would be rejected, no preview is shown.
export function previewForDrop(
  state: FigureState,
  source: DragPayload,
  hoverPanelId: string | null,
): DropPreview {
  if (hoverPanelId === null) return { valid: false };
  const target = state.panels.find((p) => p.id === hoverPanelId);
  if (target === undefined) return { valid: false };

  const sourcePanel = sourcePanelOf(state, source);
  if (sourcePanel?.imageId === undefined) return { valid: false };
  if (sourcePanel.id === hoverPanelId) return { valid: false }; // onto itself

  const out: DropPreview = { valid: true, targetImageId: sourcePanel.imageId };
  if (target.imageId !== undefined) {
    // Swap: the target's current image ghosts back into the source panel.
    out.sourceGhost = { panelId: sourcePanel.id, imageId: target.imageId };
  }
  return out;
}
