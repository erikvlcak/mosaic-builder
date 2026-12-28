import {
  memo,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import type { ImageLoadStatus } from "../../image/working-copy-store";
import {
  annotationRect,
  letterRects,
  type HitFigure,
} from "../../interaction/figure-hit";
import { isFocusFromKeys, isTabbing } from "../../interaction/key-owner";
import { cellKey, type FigureState } from "../../model/figure-state";
import { byPlace, cellsWithoutPanel, type Panel } from "../../model/panels";
import type { ResolvedAnnotation } from "../../model/types";
import {
  computeCellRects,
  computePanelRectMap,
  type PanelRect,
} from "../../render/coords";
import { barLabel } from "../../render/scalebar";
import { SYMBOL_LIBRARY_BY_ID } from "../../symbols/library";

interface Props {
  state: FigureState;
  hit: HitFigure;
  imageStatus: ReadonlyMap<string, ImageLoadStatus>;
  /** Panel id → how many labels of its image are out of view. */
  hiddenLabels: ReadonlyMap<string, number>;
  figurePxW: number;
  figurePxH: number;
  cssW: number;
  cssH: number;
  selectedPanelId: string | null;
  /** The cells marked for a merge, by `cellKey`. */
  markedCells: ReadonlySet<string>;
  selectedAnnotationIds: ReadonlySet<string>;
  /** `null` for the place of a deleted panel, where nothing can be selected. */
  onSelectPanel: (panelId: string | null) => void;
  onMarkPanel: (panelId: string) => void;
  /** Enter on it: frames its picture, or asks for one. */
  onOpenPanel: (panelId: string) => void;
  onRestorePanel: (row: number, col: number) => void;
  /** An annotation, or a letter as `letter:<panel id>`. */
  onSelectLabel: (id: string) => void;
  /** Enter on it. */
  onOpenLabel: (id: string) => void;
}

/** A panel, or the place of a deleted one. */
interface Stop {
  key: string;
  panel: Panel | null;
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
}

const STEPS: Partial<Record<string, (stop: Stop) => [number, number]>> = {
  ArrowLeft: ({ row, col }) => [row, col - 1],
  ArrowRight: ({ row, col, colSpan }) => [row, col + colSpan],
  ArrowUp: ({ row, col }) => [row - 1, col],
  ArrowDown: ({ row, col, rowSpan }) => [row + rowSpan, col],
};

/**
 * The figure for the keyboard and for screen readers, neither of which can do
 * anything with a canvas. Nothing here gets the mouse, so its gestures don't
 * have to know about it.
 */
export const FigureStops = memo(function FigureStops({
  state,
  hit,
  imageStatus,
  hiddenLabels,
  figurePxW,
  figurePxH,
  cssW,
  cssH,
  selectedPanelId,
  markedCells,
  selectedAnnotationIds,
  onSelectPanel,
  onMarkPanel,
  onOpenPanel,
  onRestorePanel,
  onSelectLabel,
  onOpenLabel,
}: Props): JSX.Element {
  const elements = useRef(new Map<string, HTMLElement>());
  const [focused, setFocused] = useState<string | null>(null);
  /** The one that has the focus, or had it when it was taken away. */
  const lastRef = useRef<Stop | null>(null);

  const stops = useMemo(() => stopsOf(state), [state]);
  const names = useMemo(
    () =>
      new Map(
        stops.map((s) => [
          s.key,
          nameOf(s, state, hit, imageStatus, hiddenLabels),
        ]),
      ),
    [stops, state, hit, imageStatus, hiddenLabels],
  );
  // None while letters are off, though the figure still has them.
  const letters = new Map(letterRects(hit).map((rect) => [rect.id, rect]));
  const labels = hit.figure.annotations.filter(
    (a) => a.kind !== "letter" || letters.has(a.id),
  );
  const panelRects = computePanelRectMap(
    state,
    state.panels,
    figurePxW,
    figurePxH,
  );
  const cellRects = computeCellRects(state, figurePxW, figurePxH);

  const has = (key: string | null): boolean =>
    stops.some((stop) => stop.key === key);
  const tabStop =
    [focused, selectedPanelId].find((key) => key !== null && has(key)) ??
    stops[0]?.key;

  // Merging, restoring or an Undo puts another panel there, which has to go on
  // with the focus, or the next Tab would start at the top of the window.
  useLayoutEffect(() => {
    const last = lastRef.current;
    if (last === null || has(last.key)) return;
    lastRef.current = null;
    const next = stopAt(stops, last.row, last.col);
    if (next === undefined || document.activeElement !== document.body) return;
    elements.current.get(next.key)?.focus();
    onSelectPanel(next.panel?.id ?? null);
  });

  function place(rect: PanelRect | null | undefined): React.CSSProperties {
    const { x, y, w, h } = rect ?? { x: 0, y: 0, w: 0, h: 0 };
    const [sx, sy] = [cssW / figurePxW, cssH / figurePxH];
    return { left: x * sx, top: y * sy, width: w * sx, height: h * sy };
  }

  function onPanelKey(e: KeyboardEvent, stop: Stop): void {
    if (!isFocusFromKeys() || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "Enter") {
      if (stop.panel === null) onRestorePanel(stop.row, stop.col);
      else onOpenPanel(stop.panel.id);
    } else {
      const step = STEPS[e.key];
      if (step === undefined) return;
      const next = stopAt(stops, ...step(stop));
      if (next !== undefined) {
        elements.current.get(next.key)?.focus();
        if (!e.shiftKey) onSelectPanel(next.panel?.id ?? null);
        else if (next.panel !== null) onMarkPanel(next.panel.id);
      }
    }
    e.preventDefault();
    e.stopPropagation();
  }

  return (
    <div className="figure-stops">
      <div role="listbox" aria-label="Panels" aria-multiselectable="true">
        {stops.map((stop) => {
          const { key, panel, row, col } = stop;
          const isSelected =
            markedCells.has(cellKey(row, col)) ||
            (panel !== null && panel.id === selectedPanelId);
          return (
            <div
              key={key}
              ref={(el) => {
                if (el === null) elements.current.delete(key);
                else elements.current.set(key, el);
              }}
              role="option"
              className="figure-stop"
              aria-label={names.get(key)}
              aria-selected={isSelected}
              tabIndex={key === tabStop ? 0 : -1}
              style={place(
                panel === null ? cellRects[row]?.[col] : panelRects[panel.id],
              )}
              onFocus={() => {
                lastRef.current = stop;
                setFocused(key);
                if (isTabbing()) onSelectPanel(panel?.id ?? null);
              }}
              onBlur={(e) => {
                setFocused(null);
                if (e.currentTarget.isConnected) lastRef.current = null;
              }}
              onKeyDown={(e) => onPanelKey(e, stop)}
            />
          );
        })}
      </div>
      {labels.map((label) => (
        <div
          key={label.id}
          role="button"
          className="figure-stop"
          aria-label={labelName(label)}
          aria-pressed={selectedAnnotationIds.has(label.id)}
          tabIndex={0}
          style={place(
            label.kind === "letter"
              ? letters.get(label.id)
              : annotationRect(label, hit),
          )}
          onFocus={() => {
            if (isTabbing()) onSelectLabel(label.id);
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || !isFocusFromKeys()) return;
            // Or it is a line break in the field that gets the focus.
            e.preventDefault();
            e.stopPropagation();
            onOpenLabel(label.id);
          }}
        />
      ))}
    </div>
  );
});

function stopsOf({ panels, rows, cols }: FigureState): Stop[] {
  const gaps = cellsWithoutPanel(panels, rows, cols).map(
    ({ row, col }): Stop => ({
      key: `gap-${row}-${col}`,
      panel: null,
      row,
      col,
      rowSpan: 1,
      colSpan: 1,
    }),
  );
  const ofPanels = panels.map((panel): Stop => {
    const { id, row, col, rowSpan, colSpan } = panel;
    return { key: id, panel, row, col, rowSpan, colSpan };
  });
  return [...ofPanels, ...gaps].sort(byPlace);
}

function stopAt(
  stops: readonly Stop[],
  row: number,
  col: number,
): Stop | undefined {
  return stops.find(
    (s) =>
      row >= s.row &&
      row < s.row + s.rowSpan &&
      col >= s.col &&
      col < s.col + s.colSpan,
  );
}

function nameOf(
  { panel, row, col }: Stop,
  { pool }: FigureState,
  { figure }: HitFigure,
  imageStatus: ReadonlyMap<string, ImageLoadStatus>,
  hiddenLabels: ReadonlyMap<string, number>,
): string {
  const where = `row ${row + 1}, column ${col + 1}`;
  if (panel === null) return `Deleted panel, ${where}`;
  const letter = figure.globalStyle.letters.enabled
    ? figure.annotations.find(
        (a) => a.kind === "letter" && a.panelId === panel.id,
      )
    : undefined;
  const name = letter?.kind === "letter" ? `Panel ${letter.text}` : "Panel";
  return `${name}, ${where}: ${contentOf(panel, pool, imageStatus, hiddenLabels)}`;
}

/** In words what `drawFigure` paints on the panel, and what it leaves out. */
function contentOf(
  { id, imageId, hidden }: Panel,
  pool: FigureState["pool"],
  imageStatus: ReadonlyMap<string, ImageLoadStatus>,
  hiddenLabels: ReadonlyMap<string, number>,
): string {
  if (hidden === true) return "hidden";
  if (imageId === undefined) return "empty";
  const filename = pool.find((item) => item.id === imageId)?.filename;
  if (filename === undefined) return "missing";
  const count = hiddenLabels.get(id);
  const labels =
    count === undefined
      ? ""
      : `, ${count} ${count === 1 ? "label" : "labels"} hidden`;
  switch (imageStatus.get(imageId)) {
    case "loading":
      return `${filename}, loading${labels}`;
    case "unreadable":
      return `${filename}, can't be read${labels}`;
    case "missing":
      return `${filename}, missing${labels}`;
    case undefined:
      return `${filename}${labels}`;
  }
}

function labelName(label: ResolvedAnnotation): string {
  switch (label.kind) {
    case "letter":
      return `Letter “${label.text}”`;
    case "text":
      return `Text “${label.text}”`;
    case "symbol": {
      const name = SYMBOL_LIBRARY_BY_ID.get(label.symbolId)?.label;
      return name === undefined ? "Symbol" : `Symbol, ${name}`;
    }
    case "scalebar":
      return `Scale bar, ${barLabel(label)}`;
  }
}
