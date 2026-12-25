import type { FigureState } from "../model/figure-state";
import { swapPanels, type FigureAction } from "../model/figure-actions";
import type { Panel } from "../model/panels";
import type { DragPayload } from "./drag-payload";

export interface DropEvent {
  from: DragPayload;
  targetPanelId: string;
}

export function dispatchDrop(
  state: FigureState,
  { from, targetPanelId }: DropEvent,
): FigureAction | null {
  if (!state.panels.some((p) => p.id === targetPanelId)) return null;
  const source = sourcePanelOf(state, from);
  if (source === undefined || source.id === targetPanelId) return null;
  // SWAP_PANELS covers both cases: target empty → move; occupied → swap.
  return swapPanels(source.id, targetPanelId);
}

/** None once the panel has lost its image, which can happen during the drag. */
export function sourcePanelOf(
  state: FigureState,
  from: DragPayload,
): Panel | undefined {
  return state.panels.find(
    (p) => p.id === from.panelId && p.imageId !== undefined,
  );
}
