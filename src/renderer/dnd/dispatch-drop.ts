import type { FigureState } from "../model/figure-state";
import {
  placeIntoPanel,
  replaceIntoPanel,
  swapPanels,
  type FigureAction,
} from "../model/figure-actions";
import type { Panel } from "../model/panels";
import type { DragPayload } from "./drag-payload";

export interface DropEvent {
  from: DragPayload;
  targetPanelId: string;
}

export function dispatchDrop(
  state: FigureState,
  ev: DropEvent,
): FigureAction | null {
  const target = state.panels.find((p) => p.id === ev.targetPanelId);
  if (target === undefined) return null;

  const { from } = ev;
  const sourcePanel = sourcePanelOf(state, from);

  // Already placed → this is a rearrange.
  if (sourcePanel !== undefined) {
    if (sourcePanel.id === ev.targetPanelId) return null; // dropped on itself
    // SWAP_PANELS covers both cases: target empty → move; occupied → swap.
    return swapPanels(sourcePanel.id, ev.targetPanelId);
  }

  // The panel has lost its image since the drag began.
  if (from.kind === "panel") return null;

  // Not placed yet → place (empty target) or replace (occupied target).
  if (target.imageId !== undefined) {
    return replaceIntoPanel(from.imageId, ev.targetPanelId);
  }
  return placeIntoPanel(from.imageId, ev.targetPanelId);
}

/** The panel whose image is dragged; none for an unplaced image. */
export function sourcePanelOf(
  state: FigureState,
  from: DragPayload,
): Panel | undefined {
  return state.panels.find((p) =>
    from.kind === "panel"
      ? p.id === from.panelId && p.imageId !== undefined
      : p.imageId === from.imageId,
  );
}
