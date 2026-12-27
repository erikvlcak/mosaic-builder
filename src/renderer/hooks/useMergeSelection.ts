import { useCallback, useMemo, useState } from "react";
import { cellKey } from "../model/figure-state";
import { canBeMarked, type CellCoord } from "../model/merge";
import type { Panel } from "../model/panels";

export interface MergeSelection {
  /** The cells of the marked panels, by `cellKey`. */
  selected: ReadonlySet<string>;
  isSelected: (panelId: string) => boolean;
  toggle: (panelId: string) => void;
  clear: () => void;
  asCoords: () => CellCoord[];
}

/**
 * The panels that are marked for a merge. A mark belongs to its panel, so it is
 * gone with the panel, and while that can't be merged.
 */
export function useMergeSelection(panels: readonly Panel[]): MergeSelection {
  const [marked, setMarked] = useState<ReadonlySet<string>>(() => new Set());

  const toggle = useCallback((panelId: string) => {
    setMarked((prev) => {
      const next = new Set(prev);
      if (!next.delete(panelId)) next.add(panelId);
      return next;
    });
  }, []);

  const clear = useCallback(() => setMarked(new Set()), []);

  return useMemo(() => {
    const shown = panels.filter((p) => marked.has(p.id) && canBeMarked(p));
    return {
      selected: new Set(shown.map((p) => cellKey(p.row, p.col))),
      isSelected: (panelId) => shown.some((p) => p.id === panelId),
      toggle,
      clear,
      asCoords: () => shown.map(({ row, col }) => ({ row, col })),
    };
  }, [panels, marked, toggle, clear]);
}
