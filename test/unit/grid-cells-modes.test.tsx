// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  cleanup,
  render,
  screen,
  fireEvent,
  createEvent,
} from "@testing-library/react";
import { GridCells } from "../../src/renderer/components/Grid/GridCells";
import { initialFigureState } from "../../src/renderer/model/figure-state";
import type { FigureState } from "../../src/renderer/model/figure-state";
import type { PanelInteraction } from "../../src/renderer/model/panel-interaction";
import { InteractionProvider } from "../../src/renderer/interaction/InteractionContext";
import { uniformLayoutFor } from "../../src/renderer/model/grid-layout";
import { DRAG_MIME, serializeDrag } from "../../src/renderer/dnd/drag-payload";

function stateWithImage(): FigureState {
  // Default initialFigureState gives a 2x2 grid of empty panels. Place an
  // imageId on the first panel so it counts as "occupied".
  const s = initialFigureState();
  return {
    ...s,
    pool: [
      {
        id: "img1",
        filename: "a.png",
        filePath: "/a.png",
        mime: "image/png",
        width: 100,
        height: 100,
        bitDepth: 8,
      },
    ],
    panels: s.panels.map((p, i) =>
      i === 0
        ? {
            ...p,
            imageId: "img1",
            transform: {
              fit: "contain",
              panX: 0,
              panY: 0,
              zoom: 1,
              rotation: 0,
              flipH: false,
              flipV: false,
            },
          }
        : p,
    ),
  };
}

/**
 * A single full-bleed panel (not the default 2x2 grid) so the browse zone's
 * 70%/60% ratio actually exceeds the 280/120 figure-px caps — needed to tell
 * cap-then-scale apart from scale-then-cap (see the 2x-scale test below).
 */
function singlePanelState(): FigureState {
  const s = initialFigureState();
  return {
    ...s,
    rows: 1,
    cols: 1,
    panels: [{ id: s.panels[0]!.id, row: 0, col: 0, rowSpan: 1, colSpan: 1 }],
    layout: uniformLayoutFor(1, 1),
  };
}

function renderGrid(opts: {
  interaction: PanelInteraction;
  onPanelClick?: (id: string) => void;
  onPanelDoubleClick?: (id: string) => void;
  /** Default false matches SpaceHeldContext's un-provided default. */
  spaceHeld?: boolean;
  onPanelShiftClick?: (panelId: string) => void;
  /** Of the first panel. */
  hiddenLabels?: number;
}): {
  state: FigureState;
  onPanelClick: ReturnType<typeof vi.fn>;
  onPanelDoubleClick: ReturnType<typeof vi.fn>;
  onPanelBrowseClick: ReturnType<typeof vi.fn>;
} {
  const state = stateWithImage();
  const onPanelClick = vi.fn(opts.onPanelClick);
  const onPanelDoubleClick = vi.fn(opts.onPanelDoubleClick);
  const onPanelBrowseClick = vi.fn();
  render(
    <InteractionProvider spaceHeld={opts.spaceHeld ?? false}>
      <GridCells
        state={state}
        figurePxW={800}
        figurePxH={600}
        cssW={800}
        cssH={600}
        onDrop={vi.fn()}
        hoverPanelId={null}
        onHoverPanelChange={vi.fn()}
        dragSource={null}
        onDragSourceChange={vi.fn()}
        selection={new Set<string>()}
        onPanelShiftClick={opts.onPanelShiftClick ?? vi.fn()}
        panelInteraction={opts.interaction}
        onPanelClick={onPanelClick}
        onPanelDoubleClick={onPanelDoubleClick}
        hiddenLabels={
          new Map(
            opts.hiddenLabels === undefined
              ? []
              : [[state.panels[0]!.id, opts.hiddenLabels]],
          )
        }
        onHoleClick={vi.fn()}
        onPanelBrowseClick={onPanelBrowseClick}
      />
    </InteractionProvider>,
  );
  return { state, onPanelClick, onPanelDoubleClick, onPanelBrowseClick };
}

describe("GridCells — labels out of view", () => {
  it.each([
    [
      1,
      "1 label hidden",
      "1 label is hidden, because its spot of the picture is cropped away or out of view.",
    ],
    [
      2,
      "2 labels hidden",
      "2 labels are hidden, because their spots of the picture are cropped away or out of view.",
    ],
  ])("%i of them are said on the image, with why", (count, text, title) => {
    renderGrid({ interaction: null, hiddenLabels: count });
    const badge = screen.getByText(text);
    expect(badge.title).toBe(title);
    expect(screen.getByTestId("panel-0-0").contains(badge)).toBe(true);
    expect(screen.getAllByText(/labels? hidden$/)).toEqual([badge]);
  });

  it("are no control: a press there is one on the image", () => {
    const { state, onPanelClick, onPanelDoubleClick } = renderGrid({
      interaction: null,
      hiddenLabels: 1,
    });
    const badge = screen.getByText("1 label hidden");
    fireEvent.click(badge);
    expect(onPanelClick).toHaveBeenCalledWith(state.panels[0]!.id);
    fireEvent.doubleClick(badge);
    expect(onPanelDoubleClick).toHaveBeenCalledWith(state.panels[0]!.id);
  });
});

describe("GridCells — selected vs editing modes", () => {
  it("single-click on image panel calls onPanelClick", () => {
    const { state, onPanelClick } = renderGrid({ interaction: null });
    const p = state.panels[0]!;
    fireEvent.click(screen.getByTestId(`panel-${p.row}-${p.col}`));
    expect(onPanelClick).toHaveBeenCalledWith(p.id);
  });

  it("double-click on image panel calls onPanelDoubleClick", () => {
    const { state, onPanelDoubleClick } = renderGrid({ interaction: null });
    const p = state.panels[0]!;
    fireEvent.doubleClick(screen.getByTestId(`panel-${p.row}-${p.col}`));
    expect(onPanelDoubleClick).toHaveBeenCalledWith(p.id);
  });

  it("occupied panel is HTML5-draggable without pre-selection (drag = pick up the image)", () => {
    const { state } = renderGrid({ interaction: null });
    const p = state.panels[0]!;
    const el = screen.getByTestId(`panel-${p.row}-${p.col}`);
    expect(el.getAttribute("draggable")).toBe("true");
    // Stamped as an interactive panel so the viewport pan owner never
    // starts a pan on it.
    expect(el.getAttribute("data-interactive")).toBe("panel");
  });

  it("no panel's image can be picked up in Frame mode or with Space held", () => {
    // The browser would take the drag, and the frame or the canvas stay put.
    const isDraggable = (interaction: PanelInteraction, spaceHeld: boolean) => {
      const { state } = renderGrid({ interaction, spaceHeld });
      const p = state.panels[0]!;
      const el = screen.getByTestId(`panel-${p.row}-${p.col}`);
      const draggable = el.getAttribute("draggable");
      cleanup();
      return draggable;
    };
    const { id } = stateWithImage().panels[0]!;
    expect(isDraggable({ mode: "editing", panelId: id }, false)).toBe("false");
    expect(isDraggable({ mode: "selected", panelId: id }, true)).toBe("false");
    expect(isDraggable({ mode: "selected", panelId: id }, false)).toBe("true");
  });

  it("empty panel is NOT draggable and is pannable background (no data-interactive)", () => {
    const { state } = renderGrid({ interaction: null });
    const empty = state.panels.find((p) => p.imageId === undefined)!;
    const el = screen.getByTestId(`panel-${empty.row}-${empty.col}`);
    expect(el.getAttribute("draggable")).toBe("false");
    expect(el.getAttribute("data-interactive")).toBeNull();
    // Pannable background shows the grab cursor (Part 3 cursor spec).
    expect(el.style.cursor).toBe("grab");
  });

  it("dragstart on an occupied panel writes its panel and reports the drag source", () => {
    const state = stateWithImage();
    const p = state.panels[0]!;
    const onDragSourceChange = vi.fn();
    render(
      <GridCells
        state={state}
        figurePxW={800}
        figurePxH={600}
        cssW={800}
        cssH={600}
        onDrop={vi.fn()}
        hoverPanelId={null}
        onHoverPanelChange={vi.fn()}
        dragSource={null}
        onDragSourceChange={onDragSourceChange}
        selection={new Set()}
        onPanelShiftClick={vi.fn()}
        panelInteraction={null}
        onPanelClick={vi.fn()}
        onPanelDoubleClick={vi.fn()}
        hiddenLabels={new Map()}
        onHoleClick={vi.fn()}
      />,
    );
    const setData = vi.fn();
    fireEvent.dragStart(screen.getByTestId(`panel-${p.row}-${p.col}`), {
      dataTransfer: { setData, effectAllowed: "uninitialized" },
    });
    // The panel, not the image: dispatchDrop makes a move or a swap of it.
    expect(setData).toHaveBeenCalledWith(
      "application/x-mosaic-drag",
      JSON.stringify({ panelId: p.id }),
    );
    expect(onDragSourceChange).toHaveBeenCalledWith({
      panelId: p.id,
    });
  });

  it("selected image panel shows solid focus outline (no grab cursor — drag pans)", () => {
    const s = stateWithImage();
    const p = s.panels[0]!;
    render(
      <GridCells
        state={s}
        figurePxW={800}
        figurePxH={600}
        cssW={800}
        cssH={600}
        onDrop={vi.fn()}
        hoverPanelId={null}
        onHoverPanelChange={vi.fn()}
        dragSource={null}
        onDragSourceChange={vi.fn()}
        selection={new Set()}
        onPanelShiftClick={vi.fn()}
        panelInteraction={{ mode: "selected", panelId: p.id }}
        onPanelClick={vi.fn()}
        onPanelDoubleClick={vi.fn()}
        hiddenLabels={new Map()}
        onHoleClick={vi.fn()}
      />,
    );
    const el = screen.getByTestId(`panel-${p.row}-${p.col}`);
    expect(el.style.cursor).toBe("default");
    // Selected outline is a solid accent stroke (unified selection chrome).
    expect(el.style.outline).toContain("solid");
    expect(el.style.outline).toContain("var(--c-accent)");
  });

  it("editing image panel shows NO outline from GridCells (PanelInteractionLayer owns it)", () => {
    const s = stateWithImage();
    const p = s.panels[0]!;
    render(
      <GridCells
        state={s}
        figurePxW={800}
        figurePxH={600}
        cssW={800}
        cssH={600}
        onDrop={vi.fn()}
        hoverPanelId={null}
        onHoverPanelChange={vi.fn()}
        dragSource={null}
        onDragSourceChange={vi.fn()}
        selection={new Set()}
        onPanelShiftClick={vi.fn()}
        panelInteraction={{ mode: "editing", panelId: p.id }}
        onPanelClick={vi.fn()}
        onPanelDoubleClick={vi.fn()}
        hiddenLabels={new Map()}
        onHoleClick={vi.fn()}
      />,
    );
    const el = screen.getByTestId(`panel-${p.row}-${p.col}`);
    // Falls through to the transparent dashed default (the "neither" branch).
    expect(el.style.outline).toContain("dashed transparent");
  });

  it("shift-click on 1x1 image panel still toggles merge selection (does NOT enter selected mode)", () => {
    const s = stateWithImage();
    const p = s.panels[0]!;
    const onPanelClick = vi.fn();
    const onPanelDoubleClick = vi.fn();
    const onPanelShiftClick = vi.fn();
    render(
      <GridCells
        state={s}
        figurePxW={800}
        figurePxH={600}
        cssW={800}
        cssH={600}
        onDrop={vi.fn()}
        hoverPanelId={null}
        onHoverPanelChange={vi.fn()}
        dragSource={null}
        onDragSourceChange={vi.fn()}
        selection={new Set()}
        onPanelShiftClick={onPanelShiftClick}
        panelInteraction={null}
        onPanelClick={onPanelClick}
        onPanelDoubleClick={onPanelDoubleClick}
        hiddenLabels={new Map()}
        onHoleClick={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByTestId(`panel-${p.row}-${p.col}`), {
      shiftKey: true,
    });
    expect(onPanelShiftClick).toHaveBeenCalledWith(p.id);
    expect(onPanelClick).not.toHaveBeenCalled();
    expect(onPanelDoubleClick).not.toHaveBeenCalled();
  });

  it("empty panel in selected mode shows NO green outline (only image panels do)", () => {
    const s = stateWithImage();
    // The state has 4 panels (default 2x2). panel index 1 is empty (no imageId).
    const emptyPanel = s.panels.find((p) => p.imageId === undefined);
    if (emptyPanel === undefined) {
      expect.fail("test setup expects at least one empty panel");
    }
    render(
      <GridCells
        state={s}
        figurePxW={800}
        figurePxH={600}
        cssW={800}
        cssH={600}
        onDrop={vi.fn()}
        hoverPanelId={null}
        onHoverPanelChange={vi.fn()}
        dragSource={null}
        onDragSourceChange={vi.fn()}
        selection={new Set()}
        onPanelShiftClick={vi.fn()}
        panelInteraction={{ mode: "selected", panelId: emptyPanel.id }}
        onPanelClick={vi.fn()}
        onPanelDoubleClick={vi.fn()}
        hiddenLabels={new Map()}
        onHoleClick={vi.fn()}
      />,
    );
    const el = screen.getByTestId(`panel-${emptyPanel.row}-${emptyPanel.col}`);
    // Falls through to the transparent dashed default — no accent selection stroke.
    expect(el.style.outline).toContain("dashed transparent");
    expect(el.style.outline).not.toContain("var(--c-accent)");
  });
});

describe("GridCells — hidden panels and holes (spec 02)", () => {
  it("renders the 'hidden' badge for a hidden panel", () => {
    const s = stateWithImage();
    s.panels = s.panels.map((p, i) => (i === 1 ? { ...p, hidden: true } : p));
    const hiddenPanel = s.panels[1]!;
    render(
      <GridCells
        state={s}
        figurePxW={800}
        figurePxH={600}
        cssW={800}
        cssH={600}
        onDrop={vi.fn()}
        hoverPanelId={null}
        onHoverPanelChange={vi.fn()}
        dragSource={null}
        onDragSourceChange={vi.fn()}
        selection={new Set()}
        onPanelShiftClick={vi.fn()}
        panelInteraction={null}
        onPanelClick={vi.fn()}
        onPanelDoubleClick={vi.fn()}
        hiddenLabels={new Map()}
        onHoleClick={vi.fn()}
      />,
    );
    const el = screen.getByTestId(
      `panel-${hiddenPanel.row}-${hiddenPanel.col}`,
    );
    expect(el.getAttribute("data-hidden")).toBe("true");
    expect(el.querySelector(".grid-panel-hidden-badge")).not.toBeNull();
  });

  it("renders a hole cell when a panel is missing for a coord", () => {
    const s = stateWithImage();
    // Drop the (1,1) panel.
    s.panels = s.panels.filter((p) => !(p.row === 1 && p.col === 1));
    render(
      <GridCells
        state={s}
        figurePxW={800}
        figurePxH={600}
        cssW={800}
        cssH={600}
        onDrop={vi.fn()}
        hoverPanelId={null}
        onHoverPanelChange={vi.fn()}
        dragSource={null}
        onDragSourceChange={vi.fn()}
        selection={new Set()}
        onPanelShiftClick={vi.fn()}
        panelInteraction={null}
        onPanelClick={vi.fn()}
        onPanelDoubleClick={vi.fn()}
        hiddenLabels={new Map()}
        onHoleClick={vi.fn()}
      />,
    );
    expect(screen.getByTestId("hole-1-1")).toBeTruthy();
  });

  it("clicking a hole calls onHoleClick with the cell coords", () => {
    const s = stateWithImage();
    s.panels = s.panels.filter((p) => !(p.row === 1 && p.col === 1));
    const onHoleClick = vi.fn();
    render(
      <GridCells
        state={s}
        figurePxW={800}
        figurePxH={600}
        cssW={800}
        cssH={600}
        onDrop={vi.fn()}
        hoverPanelId={null}
        onHoverPanelChange={vi.fn()}
        dragSource={null}
        onDragSourceChange={vi.fn()}
        selection={new Set()}
        onPanelShiftClick={vi.fn()}
        panelInteraction={null}
        onPanelClick={vi.fn()}
        onPanelDoubleClick={vi.fn()}
        hiddenLabels={new Map()}
        onHoleClick={onHoleClick}
      />,
    );
    fireEvent.click(screen.getByTestId("hole-1-1"));
    expect(onHoleClick).toHaveBeenCalledWith(1, 1);
  });
});

describe("GridCells — track-resize handles (spec 11)", () => {
  it("renders cols-1 vertical handles and rows-1 horizontal handles in uniform mode", () => {
    const state = initialFigureState();
    render(
      <GridCells
        state={state}
        figurePxW={800}
        figurePxH={600}
        cssW={800}
        cssH={600}
        onDrop={vi.fn()}
        hoverPanelId={null}
        onHoverPanelChange={vi.fn()}
        dragSource={null}
        onDragSourceChange={vi.fn()}
        selection={new Set()}
        onPanelShiftClick={vi.fn()}
        panelInteraction={null}
        onPanelClick={vi.fn()}
        onPanelDoubleClick={vi.fn()}
        hiddenLabels={new Map()}
        onHoleClick={vi.fn()}
        onTrackWeightChange={vi.fn()}
      />,
    );
    expect(screen.getByTestId("track-handle-col-0")).toBeTruthy();
    expect(screen.getByTestId("track-handle-row-0")).toBeTruthy();
    expect(screen.queryByTestId("track-handle-col-1")).toBeNull();
  });

  it("does not render track handles in free mode", () => {
    const state: FigureState = {
      ...initialFigureState(),
      layout: {
        kind: "free",
        rects: {},
      },
    };
    render(
      <GridCells
        state={state}
        figurePxW={800}
        figurePxH={600}
        cssW={800}
        cssH={600}
        onDrop={vi.fn()}
        hoverPanelId={null}
        onHoverPanelChange={vi.fn()}
        dragSource={null}
        onDragSourceChange={vi.fn()}
        selection={new Set()}
        onPanelShiftClick={vi.fn()}
        panelInteraction={null}
        onPanelClick={vi.fn()}
        onPanelDoubleClick={vi.fn()}
        hiddenLabels={new Map()}
        onHoleClick={vi.fn()}
        onTrackWeightChange={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("track-handle-col-0")).toBeNull();
  });

  it("dragging a column handle calls onTrackWeightChange with axis col, index 0, and a weight", () => {
    const onTrackWeightChange = vi.fn();
    const state = initialFigureState();
    render(
      <GridCells
        state={state}
        figurePxW={800}
        figurePxH={600}
        cssW={800}
        cssH={600}
        onDrop={vi.fn()}
        hoverPanelId={null}
        onHoverPanelChange={vi.fn()}
        dragSource={null}
        onDragSourceChange={vi.fn()}
        selection={new Set()}
        onPanelShiftClick={vi.fn()}
        panelInteraction={null}
        onPanelClick={vi.fn()}
        onPanelDoubleClick={vi.fn()}
        hiddenLabels={new Map()}
        onHoleClick={vi.fn()}
        onTrackWeightChange={onTrackWeightChange}
      />,
    );
    // jsdom has no pointer events.
    vi.stubGlobal("PointerEvent", MouseEvent);
    const handle = screen.getByTestId("track-handle-col-0");
    fireEvent.pointerDown(handle, {
      pointerId: 1,
      clientX: 400,
      clientY: 300,
      button: 0,
    });
    fireEvent.pointerMove(handle, {
      pointerId: 1,
      clientX: 500,
      clientY: 300,
    });
    fireEvent.pointerUp(handle, { pointerId: 1, clientX: 500, clientY: 300 });
    expect(onTrackWeightChange).toHaveBeenCalled();
    const call = onTrackWeightChange.mock.calls[0]!;
    expect(call[0]).toBe("col");
    expect(call[1]).toBe(0);
    expect(call[2]).toBeGreaterThan(0.5);
    vi.unstubAllGlobals();
  });
});

/**
 * 800 × 600 with 12 px gutters, all around as well: 764 px are left for the
 * columns and 564 px for the rows. The figure is shown at its own size.
 */
describe("GridCells — cells, gaps and strips of an uneven grid", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const cell = (row: number, col: number, colSpan = 1) => ({
    id: `p-${row}-${col}`,
    row,
    col,
    rowSpan: 1,
    colSpan,
  });

  function show(
    panels: FigureState["panels"],
    weights: { col: number[]; row: number[] },
  ) {
    const onTrackWeightChange = vi.fn();
    const state: FigureState = {
      ...initialFigureState(),
      rows: weights.row.length,
      cols: weights.col.length,
      panels,
      layout: {
        kind: "uniform",
        colWeights: weights.col,
        rowWeights: weights.row,
      },
    };
    render(
      <GridCells
        state={state}
        figurePxW={800}
        figurePxH={600}
        cssW={800}
        cssH={600}
        onDrop={vi.fn()}
        hoverPanelId={null}
        onHoverPanelChange={vi.fn()}
        dragSource={null}
        onDragSourceChange={vi.fn()}
        selection={new Set(["0,1"])}
        onPanelShiftClick={vi.fn()}
        panelInteraction={null}
        onPanelClick={vi.fn()}
        onPanelDoubleClick={vi.fn()}
        hiddenLabels={new Map()}
        onHoleClick={vi.fn()}
        onTrackWeightChange={onTrackWeightChange}
      />,
    );
    return { onTrackWeightChange };
  }

  const box = (el: HTMLElement): number[] =>
    [el.style.left, el.style.top, el.style.width, el.style.height].map(
      parseFloat,
    );
  const boxes = (testId: string): number[][] =>
    screen.queryAllByTestId(testId).map(box);

  const EVEN = [0.5, 0.5];
  const UNEVEN = [0.25, 0.75];

  it("draws a gap and a Shift-click mark where the row and column weights put the cell", () => {
    show([cell(0, 0), cell(1, 0), cell(1, 1)], { col: UNEVEN, row: UNEVEN });
    expect(boxes("hole-0-1")).toEqual([[215, 12, 573, 141]]);
    expect(boxes("cell-sel-0-1")).toEqual([[215, 12, 573, 141]]);
  });

  it("puts the strips on the gutters, along all rows and columns", () => {
    show([cell(0, 0), cell(0, 1), cell(1, 0), cell(1, 1)], {
      col: UNEVEN,
      row: UNEVEN,
    });
    expect(boxes("track-handle-col-0")).toEqual([[203, 12, 12, 576]]);
    expect(boxes("track-handle-row-0")).toEqual([[12, 153, 776, 12]]);
  });

  it("keeps a column's strip on its gutter after a merge, outside the merged panel", () => {
    const { onTrackWeightChange } = show(
      [cell(0, 0, 2), cell(1, 0), cell(1, 1)],
      { col: EVEN, row: EVEN },
    );
    expect(boxes("track-handle-col-0")).toEqual([[394, 306, 12, 282]]);
    expect(boxes("track-handle-row-0")).toEqual([[12, 294, 776, 12]]);
    // jsdom has no pointer events.
    vi.stubGlobal("PointerEvent", MouseEvent);
    const strip = screen.getByTestId("track-handle-col-0");
    fireEvent.pointerDown(strip, { clientX: 397, button: 0 });
    fireEvent.pointerMove(strip, { clientX: 399 });
    expect(onTrackWeightChange).not.toHaveBeenCalled();
    // The columns share 764 px, so a quarter of them is 191 px.
    fireEvent.pointerMove(strip, { clientX: 397 - 191 });
    expect(onTrackWeightChange.mock.calls).toEqual([["col", 0, 0.25]]);
  });

  it("splits a strip around a merged panel between two rows", () => {
    show([cell(0, 0), cell(0, 1), cell(1, 0, 2), cell(2, 0), cell(2, 1)], {
      col: EVEN,
      row: [0.25, 0.5, 0.25],
    });
    // 552 px are left for three rows: 138, 276 and 138.
    expect(boxes("track-handle-col-0")).toEqual([
      [394, 12, 12, 138],
      [394, 450, 12, 138],
    ]);
  });

  it("has a strip beside a column without a panel", () => {
    show([cell(0, 0), cell(1, 0)], { col: EVEN, row: EVEN });
    expect(boxes("track-handle-col-0")).toEqual([[394, 12, 12, 576]]);
  });
});

describe("GridCells — empty-panel browse zone", () => {
  it("renders a browse zone on empty panels only", () => {
    const { state } = renderGrid({ interaction: null });
    const occupied = state.panels.find((p) => p.imageId !== undefined)!;
    const empty = state.panels.find((p) => p.imageId === undefined)!;
    expect(
      screen.queryByTestId(`browse-zone-${occupied.row}-${occupied.col}`),
    ).toBeNull();
    expect(
      screen.getByTestId(`browse-zone-${empty.row}-${empty.col}`),
    ).toBeTruthy();
  });

  it("clicking the browse zone calls onPanelBrowseClick and not onPanelClick", () => {
    const { state, onPanelBrowseClick, onPanelClick } = renderGrid({
      interaction: null,
    });
    const empty = state.panels.find((p) => p.imageId === undefined)!;
    fireEvent.click(
      screen.getByTestId(`browse-zone-${empty.row}-${empty.col}`),
    );
    expect(onPanelBrowseClick).toHaveBeenCalledWith(empty.id);
    expect(onPanelClick).not.toHaveBeenCalled();
  });

  it("does not call onPanelBrowseClick when Space is held (pan owns the gesture)", () => {
    // Space+drag always pans the viewport (the One Rule's escape hatch); a
    // pan that starts and ends inside this button still fires a terminal
    // click, and that click must not also open the file picker or bubble to
    // panel selection (pre-branch behavior: Space+click on an empty panel
    // did nothing, so a suppressed browse click must stay fully suppressed).
    const { state, onPanelBrowseClick, onPanelClick } = renderGrid({
      interaction: null,
      spaceHeld: true,
    });
    const empty = state.panels.find((p) => p.imageId === undefined)!;
    fireEvent.click(
      screen.getByTestId(`browse-zone-${empty.row}-${empty.col}`),
    );
    expect(onPanelBrowseClick).not.toHaveBeenCalled();
    expect(onPanelClick).not.toHaveBeenCalled();
  });

  it("Shift-click on the browse zone marks the panel for merging", () => {
    const onPanelShiftClick = vi.fn();
    const { state, onPanelBrowseClick, onPanelClick } = renderGrid({
      interaction: null,
      onPanelShiftClick,
    });
    const empty = state.panels.find((p) => p.imageId === undefined)!;
    const zone = screen.getByTestId(`browse-zone-${empty.row}-${empty.col}`);
    fireEvent.click(zone, { shiftKey: true });
    expect(onPanelShiftClick.mock.calls).toEqual([[empty.id]]);
    expect(onPanelBrowseClick).not.toHaveBeenCalled();
    expect(onPanelClick).not.toHaveBeenCalled();
  });

  it("does nothing on a Shift-click there when Space is held", () => {
    const onPanelShiftClick = vi.fn();
    const { state, onPanelBrowseClick } = renderGrid({
      interaction: null,
      spaceHeld: true,
      onPanelShiftClick,
    });
    const empty = state.panels.find((p) => p.imageId === undefined)!;
    const zone = screen.getByTestId(`browse-zone-${empty.row}-${empty.col}`);
    fireEvent.click(zone, { shiftKey: true });
    expect(onPanelShiftClick).not.toHaveBeenCalled();
    expect(onPanelBrowseClick).not.toHaveBeenCalled();
  });

  it("still calls onPanelBrowseClick on a plain click when Space is not held", () => {
    const { state, onPanelBrowseClick } = renderGrid({
      interaction: null,
      spaceHeld: false,
    });
    const empty = state.panels.find((p) => p.imageId === undefined)!;
    fireEvent.click(
      screen.getByTestId(`browse-zone-${empty.row}-${empty.col}`),
    );
    expect(onPanelBrowseClick).toHaveBeenCalledWith(empty.id);
  });

  it("leaves a drag in the middle of an empty panel to the view", () => {
    const { state } = renderGrid({ interaction: null });
    const empty = state.panels.find((p) => p.imageId === undefined)!;
    const el = screen.getByTestId(`browse-zone-${empty.row}-${empty.col}`);
    expect(el.closest("[data-interactive]")).toBeNull();
    expect(el.tagName).toBe("BUTTON");
  });

  it("centres the zone inside its panel at 70% x 60%", () => {
    // 2x2 grid over 800x600 with the default gutter; assert the zone's box is
    // centred within the panel rather than hard-coding gutter arithmetic.
    const { state } = renderGrid({ interaction: null });
    const empty = state.panels.find((p) => p.imageId === undefined)!;
    const zone = screen.getByTestId(`browse-zone-${empty.row}-${empty.col}`);
    const panel = screen.getByTestId(`panel-${empty.row}-${empty.col}`);
    const px = (v: string): number => Number(v.replace("px", ""));
    const panelW = px(panel.style.width);
    const panelH = px(panel.style.height);
    expect(px(zone.style.width)).toBeCloseTo(Math.min(panelW * 0.7, 280), 5);
    expect(px(zone.style.height)).toBeCloseTo(Math.min(panelH * 0.6, 120), 5);
    // Offsets are panel-relative, so left == (panelW - zoneW) / 2.
    expect(px(zone.style.left)).toBeCloseTo(
      (panelW - px(zone.style.width)) / 2,
      5,
    );
    expect(px(zone.style.top)).toBeCloseTo(
      (panelH - px(zone.style.height)) / 2,
      5,
    );
  });

  it("caps in figure-px THEN scales: at 2x CSS scale the capped width is 560, not 280", () => {
    // Cap-then-scale and scale-then-cap agree at scale 1 whenever the cap
    // doesn't bind (the 2x2 case above never hits the width cap: panel
    // figure-px width is 382, so 70% = 267.4 < 280). A single full-bleed
    // panel at 800x600 figure-px is wide enough (776 figure-px) that 70%
    // (543.2) exceeds the 280 cap, so this case can actually distinguish
    // the two orderings: cap-then-scale gives 280 * 2 = 560; scale-then-cap
    // would give 280 unscaled.
    const state = singlePanelState();
    render(
      <GridCells
        state={state}
        figurePxW={800}
        figurePxH={600}
        cssW={1600}
        cssH={1200}
        onDrop={vi.fn()}
        hoverPanelId={null}
        onHoverPanelChange={vi.fn()}
        dragSource={null}
        onDragSourceChange={vi.fn()}
        selection={new Set<string>()}
        onPanelShiftClick={vi.fn()}
        panelInteraction={null}
        onPanelClick={vi.fn()}
        onPanelDoubleClick={vi.fn()}
        hiddenLabels={new Map()}
        onHoleClick={vi.fn()}
        onPanelBrowseClick={vi.fn()}
      />,
    );
    const empty = state.panels[0]!;
    const zone = screen.getByTestId(`browse-zone-${empty.row}-${empty.col}`);
    const px = (v: string): number => Number(v.replace("px", ""));
    expect(px(zone.style.width)).toBeCloseTo(560, 5);
    expect(px(zone.style.height)).toBeCloseTo(240, 5);
  });

  it("renders no browse zone on a hidden panel", () => {
    const base = stateWithImage();
    const hiddenTarget = base.panels.find((p) => p.imageId === undefined)!;
    const state: FigureState = {
      ...base,
      panels: base.panels.map((p) =>
        p.id === hiddenTarget.id ? { ...p, hidden: true } : p,
      ),
    };
    render(
      <GridCells
        state={state}
        figurePxW={800}
        figurePxH={600}
        cssW={800}
        cssH={600}
        onDrop={vi.fn()}
        hoverPanelId={null}
        onHoverPanelChange={vi.fn()}
        dragSource={null}
        onDragSourceChange={vi.fn()}
        selection={new Set<string>()}
        onPanelShiftClick={vi.fn()}
        panelInteraction={null}
        onPanelClick={vi.fn()}
        onPanelDoubleClick={vi.fn()}
        hiddenLabels={new Map()}
        onHoleClick={vi.fn()}
        onPanelBrowseClick={vi.fn()}
      />,
    );
    expect(
      screen.queryByTestId(
        `browse-zone-${hiddenTarget.row}-${hiddenTarget.col}`,
      ),
    ).toBeNull();
  });

  it("a drop over the browse zone still reaches the panel's onDrop handler by bubbling", () => {
    // The button sets no drag handlers and does not stopPropagation on drag
    // events (only on click), so dragover/drop must bubble untouched to the
    // panel div underneath — this is what keeps drop-to-centre working.
    const state = stateWithImage();
    const empty = state.panels.find((p) => p.imageId === undefined)!;
    const onDrop = vi.fn();
    render(
      <GridCells
        state={state}
        figurePxW={800}
        figurePxH={600}
        cssW={800}
        cssH={600}
        onDrop={onDrop}
        hoverPanelId={null}
        onHoverPanelChange={vi.fn()}
        dragSource={null}
        onDragSourceChange={vi.fn()}
        selection={new Set<string>()}
        onPanelShiftClick={vi.fn()}
        panelInteraction={null}
        onPanelClick={vi.fn()}
        onPanelDoubleClick={vi.fn()}
        hiddenLabels={new Map()}
        onHoleClick={vi.fn()}
        onPanelBrowseClick={vi.fn()}
      />,
    );
    const zone = screen.getByTestId(`browse-zone-${empty.row}-${empty.col}`);
    const payload = serializeDrag({ panelId: "from" });
    const dataTransfer = {
      types: [DRAG_MIME],
      getData: (mime: string) => (mime === DRAG_MIME ? payload : ""),
      setData: () => {},
      dropEffect: "none",
      effectAllowed: "all",
    };

    const dragOverEvent = createEvent.dragOver(zone);
    Object.defineProperty(dragOverEvent, "dataTransfer", {
      get: () => dataTransfer,
    });
    fireEvent(zone, dragOverEvent);

    const dropEvent = createEvent.drop(zone);
    Object.defineProperty(dropEvent, "dataTransfer", {
      get: () => dataTransfer,
    });
    fireEvent(zone, dropEvent);

    expect(onDrop).toHaveBeenCalledWith({
      from: { panelId: "from" },
      targetPanelId: empty.id,
    });
  });
});
