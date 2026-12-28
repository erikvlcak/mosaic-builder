// @vitest-environment jsdom
/**
 * Behavior tests for the AnnotationInteractionLayer's text creation flow.
 * Locks in the fix for the "text option is not working" bug:
 *
 *  - Clicking inside the inline text-input does NOT bubble up to the layer's
 *    onPointerDown (which would call setPendingText again, remounting the
 *    input and dropping the user's typing).
 *  - Pressing Enter commits, dispatching ADD_ANNOTATION with the typed text.
 */

import { describe, it, expect, vi, beforeAll } from "vitest";
import {
  act,
  cleanup,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { type ComponentProps, createRef } from "react";
import {
  AnnotationInteractionLayer,
  type AnnotationLayerHandle,
} from "../../src/renderer/components/Annotations/AnnotationInteractionLayer";
import type { Figure } from "../../src/renderer/model/types";
import {
  DEFAULT_GLOBAL_STYLE,
  type TextStyle,
} from "../../src/renderer/model/global-style";
import type { OwnScaleBarStyle } from "../../src/renderer/model/own-style";
import type {
  ScaleBarAnnotation,
  SymbolAnnotation,
  TextAnnotation,
} from "../../src/renderer/model/annotations";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import type { PanelRect } from "../../src/renderer/render/coords";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { deriveFigure } from "../../src/renderer/model/figure-derivations";
import { uniformLayoutFor } from "../../src/renderer/model/grid-layout";
import { menuHitsAt } from "../../src/renderer/interaction/figure-hit";
import { computePanelRects } from "../../src/renderer/render/coords";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import { ScaleBarPopover } from "../../src/renderer/components/Annotations/ScaleBarPopover";
import { LENGTH_UNITS } from "../../src/renderer/components/Annotations/length-units";
import { ANY_LENGTH, hitFigure, image, label } from "../helpers/figures";

// jsdom doesn't ship a PointerEvent constructor. Without one, testing-library's
// fireEvent.pointerDown dispatches a MouseEvent with type "pointerdown" — which
// React's event system silently ignores. Polyfilling with MouseEvent is the
// standard workaround documented in jsdom issue #2527.
beforeAll(() => {
  if (typeof window !== "undefined" && !("PointerEvent" in window)) {
    class PointerEventPolyfill extends MouseEvent {
      pointerId: number;
      pointerType: string;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerId = init.pointerId ?? 1;
        this.pointerType = init.pointerType ?? "mouse";
      }
    }
    (
      window as unknown as { PointerEvent: typeof PointerEventPolyfill }
    ).PointerEvent = PointerEventPolyfill;
  }
  // jsdom doesn't implement Pointer Capture; stub the methods so handlers
  // that call setPointerCapture/hasPointerCapture don't throw.
  if (typeof Element !== "undefined") {
    if (typeof Element.prototype.setPointerCapture !== "function") {
      Element.prototype.setPointerCapture = function () {};
    }
    if (typeof Element.prototype.releasePointerCapture !== "function") {
      Element.prototype.releasePointerCapture = function () {};
    }
    if (typeof Element.prototype.hasPointerCapture !== "function") {
      Element.prototype.hasPointerCapture = function () {
        return false;
      };
    }
  }
});

const LETTERS_OFF = {
  ...DEFAULT_GLOBAL_STYLE,
  letters: { ...DEFAULT_GLOBAL_STYLE.letters, enabled: false },
};

const FIG: Figure = {
  canvas: { widthPx: 200, heightPx: 200, background: "#FFF" },
  grid: { rows: 1, cols: 1, gutterPx: 0, gutterColor: "#FFF" },
  panels: [],
  annotations: [],
  globalStyle: LETTERS_OFF,
};

function symAnno(
  id: string,
  overrides: Partial<SymbolAnnotation> = {},
): SymbolAnnotation {
  return {
    id,
    kind: "symbol",
    z: 1,
    symbolId: "shape-square",
    x: 25,
    y: 25,
    sizePx: 30,
    rotationDeg: 0,
    ...overrides,
    style: { color: "#FF0000", strokeWidthPx: 1, fillMode: "outlined" },
  };
}

function setup({ textStyle }: { textStyle?: Partial<TextStyle> } = {}): {
  dispatch: ReturnType<typeof vi.fn>;
} {
  const dispatch = vi.fn();
  const text = { ...DEFAULT_GLOBAL_STYLE.text, ...textStyle };
  render(
    <AnnotationInteractionLayer
      activeTool="text"
      symbolId="arrow-filled-right"
      nextBarLength={ANY_LENGTH}
      onNextBarLengthChange={() => {}}
      figure={{ ...FIG, globalStyle: { ...DEFAULT_GLOBAL_STYLE, text } }}
      panelRectsById={new Map()}
      imagesById={new Map()}
      cssW={200}
      cssH={200}
      figurePxW={200}
      figurePxH={200}
      selectedAnnotationIds={new Set()}
      onSelectionChange={() => {}}
      onEditingChange={() => {}}
      dispatch={dispatch}
    />,
  );
  return { dispatch };
}

describe("AnnotationInteractionLayer: text creation", () => {
  it("clicks the layer in text mode → opens the inline text input", () => {
    setup();
    const layer = screen.getByTestId("annotation-layer");
    fireEvent.pointerDown(layer, { button: 0, clientX: 80, clientY: 60 });
    expect(screen.getByTestId("anno-text-input")).toBeDefined();
  });

  it("typing into the input + Enter dispatches ADD_ANNOTATION with the typed text", () => {
    const { dispatch } = setup();
    const layer = screen.getByTestId("annotation-layer");
    fireEvent.pointerDown(layer, { button: 0, clientX: 80, clientY: 60 });
    const input = screen.getByTestId("anno-text-input");
    fireEvent.change(input, { target: { value: "hello" } });
    fireEvent.keyDown(input, { key: "Enter" });
    const adds = dispatch.mock.calls
      .map(
        ([a]) =>
          a as { type: string; annotation?: { kind: string; text?: string } },
      )
      .filter((a) => a.type === "ADD_ANNOTATION");
    expect(adds).toHaveLength(1);
    expect(adds[0]?.annotation?.kind).toBe("text");
    expect(adds[0]?.annotation?.text).toBe("hello");
  });

  it("keeps the lines and the indent of a text, and takes Shift+Enter for one more", () => {
    const { dispatch } = setup();
    const layer = screen.getByTestId("annotation-layer");
    fireEvent.pointerDown(layer, { button: 0, clientX: 80, clientY: 60 });
    const input = screen.getByTestId<HTMLTextAreaElement>("anno-text-input");
    fireEvent.change(input, { target: { value: "  one\ntwo\n" } });
    expect(input.value).toBe("  one\ntwo\n");
    // Not prevented, so the browser adds the line.
    expect(fireEvent.keyDown(input, { key: "Enter", shiftKey: true })).toBe(
      true,
    );
    expect(dispatch).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "ADD_ANNOTATION",
        annotation: expect.objectContaining({
          text: "  one\ntwo",
        }) as TextAnnotation,
      }),
    );
  });

  it("adds no text of blanks alone", () => {
    const { dispatch } = setup();
    const layer = screen.getByTestId("annotation-layer");
    fireEvent.pointerDown(layer, { button: 0, clientX: 80, clientY: 60 });
    const input = screen.getByTestId("anno-text-input");
    fireEvent.change(input, { target: { value: " \n " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("types a pale text on a dark ground", () => {
    setup({ textStyle: { color: "#FFFFFF" } });
    const layer = screen.getByTestId("annotation-layer");
    fireEvent.pointerDown(layer, { button: 0, clientX: 80, clientY: 60 });
    const input = screen.getByTestId("anno-text-input");
    expect(input.getAttribute("data-ground")).toBe("dark");
  });

  it("adds a text without a style of its own", () => {
    const { dispatch } = setup({ textStyle: { color: "#FFFFFF" } });
    const layer = screen.getByTestId("annotation-layer");
    fireEvent.pointerDown(layer, { button: 0, clientX: 80, clientY: 60 });
    const input = screen.getByTestId("anno-text-input");
    fireEvent.change(input, { target: { value: "legend" } });
    fireEvent.keyDown(input, { key: "Enter" });
    const add = dispatch.mock.calls
      .map(([a]) => a as { type: string; annotation?: TextAnnotation })
      .find((a) => a.type === "ADD_ANNOTATION");
    expect(add?.annotation?.text).toBe("legend");
    expect(add?.annotation).not.toHaveProperty("style");
  });

  it("switching tools mid-type commits the pending text instead of dropping it (4.1)", () => {
    const dispatch = vi.fn();
    const props = {
      symbolId: "arrow-filled-right",
      nextBarLength: ANY_LENGTH,
      onNextBarLengthChange: () => {},
      figure: FIG,
      panelRectsById: new Map(),
      imagesById: new Map(),
      cssW: 200,
      cssH: 200,
      figurePxW: 200,
      figurePxH: 200,
      selectedAnnotationIds: new Set<string>(),
      onSelectionChange: () => {},
      onEditingChange: () => {},
      dispatch,
    };
    const { rerender } = render(
      <AnnotationInteractionLayer activeTool="text" {...props} />,
    );
    const layer = screen.getByTestId("annotation-layer");
    fireEvent.pointerDown(layer, { button: 0, clientX: 80, clientY: 60 });
    fireEvent.change(screen.getByTestId("anno-text-input"), {
      target: { value: "caption" },
    });
    // User clicks another tool button WITHOUT pressing Enter/blur.
    rerender(<AnnotationInteractionLayer activeTool="select" {...props} />);

    const adds = dispatch.mock.calls
      .map(([a]) => a as { type: string; annotation?: { text?: string } })
      .filter((a) => a.type === "ADD_ANNOTATION");
    expect(adds).toHaveLength(1);
    expect(adds[0]?.annotation?.text).toBe("caption");
  });
});

describe("AnnotationInteractionLayer: symbol creation + handles", () => {
  function setupSymbolTool(
    symbolId = "arrow-filled-right",
    opts?: {
      panelRectsById?: Map<string, PanelRect>;
      imagesById?: Map<string, ImagePoolItem>;
      figureOverride?: Figure;
    },
  ): {
    dispatch: ReturnType<typeof vi.fn>;
    onSelect: ReturnType<typeof vi.fn>;
  } {
    const dispatch = vi.fn();
    const onSelect = vi.fn();
    render(
      <AnnotationInteractionLayer
        activeTool="symbol"
        symbolId={symbolId}
        nextBarLength={ANY_LENGTH}
        onNextBarLengthChange={() => {}}
        figure={opts?.figureOverride ?? FIG}
        panelRectsById={opts?.panelRectsById ?? new Map()}
        imagesById={opts?.imagesById ?? new Map()}
        cssW={200}
        cssH={200}
        figurePxW={200}
        figurePxH={200}
        selectedAnnotationIds={new Set()}
        onSelectionChange={onSelect}
        onEditingChange={() => {}}
        dispatch={dispatch}
      />,
    );
    return { dispatch, onSelect };
  }

  function setupSelectedSymbol(symbol: SymbolAnnotation): {
    dispatch: ReturnType<typeof vi.fn>;
    onSelect: ReturnType<typeof vi.fn>;
  } {
    const dispatch = vi.fn();
    const onSelect = vi.fn();
    const figureWithSymbol: Figure = {
      ...FIG,
      annotations: [symbol],
    };
    render(
      <AnnotationInteractionLayer
        activeTool="select"
        symbolId="arrow-filled-right"
        nextBarLength={ANY_LENGTH}
        onNextBarLengthChange={() => {}}
        figure={figureWithSymbol}
        panelRectsById={new Map()}
        imagesById={new Map()}
        cssW={200}
        cssH={200}
        figurePxW={200}
        figurePxH={200}
        selectedAnnotationIds={new Set([symbol.id])}
        onSelectionChange={onSelect}
        onEditingChange={() => {}}
        dispatch={dispatch}
      />,
    );
    return { dispatch, onSelect };
  }

  it("clicking the layer in symbol mode adds the tool's shape, without a style of its own", () => {
    const { dispatch } = setupSymbolTool("shape-circle");
    const layer = screen.getByTestId("annotation-layer");
    fireEvent.pointerDown(layer, { button: 0, clientX: 100, clientY: 80 });
    const adds = dispatch.mock.calls
      .map(([a]) => a as { type: string; annotation?: SymbolAnnotation })
      .filter((a) => a.type === "ADD_ANNOTATION");
    expect(adds).toHaveLength(1);
    const ann = adds[0]!.annotation!;
    expect(ann.kind).toBe("symbol");
    expect(ann.symbolId).toBe("shape-circle");
    expect(ann).not.toHaveProperty("style");
  });

  it("symbol placement does NOT auto-select the new annotation (placement mode persists)", () => {
    const { onSelect } = setupSymbolTool();
    const layer = screen.getByTestId("annotation-layer");
    fireEvent.pointerDown(layer, { button: 0, clientX: 100, clientY: 80 });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("clicking on an image-bearing panel binds the new symbol to the image", () => {
    const panelRectsById = new Map<string, PanelRect>([
      ["p-1", { x: 0, y: 0, w: 200, h: 200 }],
    ]);
    const imagesById = new Map<string, ImagePoolItem>([
      [
        "img-1",
        {
          id: "img-1",
          filename: "x.png",
          filePath: "/tmp/x.png",
          mime: "image/png",
          width: 100,
          height: 100,
          bitDepth: 8,
        },
      ],
    ]);
    const figure: Figure = {
      ...FIG,
      panels: [
        {
          panelId: "p-1",
          row: 0,
          col: 0,
          kind: "image",
          imageId: "img-1",
          transform: {
            fit: "cover",
            zoom: 1,
            panX: 0,
            panY: 0,
            rotation: 0,
            flipH: false,
            flipV: false,
          },
        },
      ],
    };
    const { dispatch } = setupSymbolTool(undefined, {
      panelRectsById,
      imagesById,
      figureOverride: figure,
    });
    const layer = screen.getByTestId("annotation-layer");
    fireEvent.pointerDown(layer, { button: 0, clientX: 100, clientY: 100 });
    const call = dispatch.mock.calls.find(
      ([action]) => (action as { type: string }).type === "ADD_ANNOTATION",
    );
    expect(call).toBeDefined();
    const action = call![0] as {
      type: "ADD_ANNOTATION";
      annotation: SymbolAnnotation;
    };
    expect(action.annotation.imageId).toBe("img-1");
    expect(action.annotation.panelId).toBe("p-1");
    expect(action.annotation.anchor).toBeDefined();
  });

  it("renders 4 corner handles + 1 rotation handle for a selected symbol", () => {
    const sym: SymbolAnnotation = {
      id: "sym-1",
      kind: "symbol",
      z: 1,
      symbolId: "arrow-filled-right",
      x: 100,
      y: 100,
      sizePx: 60,
      rotationDeg: 0,
      style: { color: "#FF0000" },
    };
    setupSelectedSymbol(sym);
    expect(screen.getByTestId("anno-symbol-handle-tl")).toBeDefined();
    expect(screen.getByTestId("anno-symbol-handle-tr")).toBeDefined();
    expect(screen.getByTestId("anno-symbol-handle-bl")).toBeDefined();
    expect(screen.getByTestId("anno-symbol-handle-br")).toBeDefined();
    expect(screen.getByTestId("anno-symbol-handle-rotate")).toBeDefined();
  });

  it.each([
    ["in the middle", 100, 100, 60],
    ["tiny", 100, 100, 8],
    ["at the right edge", 170, 100, 60],
    ["tiny at the right edge", 196, 100, 8],
    ["at the top edge", 100, 30, 60],
    ["half out of the top right corner", 195, 5, 60],
    ["as wide as the figure", 100, 100, 200],
    ["larger than the figure", 100, 100, 300],
  ])(
    "keeps the delete button of a symbol %s in view and off its handles",
    (_where, x, y, sizePx) => {
      setupSelectedSymbol(symAnno("sym-1", { x, y, sizePx }));
      const boxOf = (id: string): Record<"x" | "y" | "w" | "h", number> => {
        const { left, top, width, height } = screen.getByTestId(id).style;
        const [bx, by, w, h] = [left, top, width, height].map(parseFloat);
        return { x: bx!, y: by!, w: w!, h: h! };
      };
      const button = boxOf("anno-delete-chip");
      expect(button.w).toBeGreaterThanOrEqual(24);
      // The pane's padding is what can be seen around the 200 px figure.
      expect(button.y).toBeGreaterThanOrEqual(-24);
      expect(button.x).toBeGreaterThanOrEqual(-24);
      expect(button.x + button.w).toBeLessThanOrEqual(224);
      // Room to take hold of the symbol itself, however small it is.
      const [tl, tr] = ["tl", "tr"].map((c) =>
        boxOf(`anno-symbol-handle-${c}`),
      );
      expect(tr!.x - (tl!.x + tl!.w)).toBeGreaterThanOrEqual(12);
      for (const name of ["tl", "tr", "bl", "br", "rotate"]) {
        const handle = boxOf(`anno-symbol-handle-${name}`);
        const isApart =
          button.x >= handle.x + handle.w ||
          handle.x >= button.x + button.w ||
          button.y >= handle.y + handle.h ||
          handle.y >= button.y + button.h;
        expect(isApart, name).toBe(true);
      }
    },
  );

  it("dragging the BR corner dispatches UPDATE_ANNOTATION with new sizePx", () => {
    const sym: SymbolAnnotation = {
      id: "sym-1",
      kind: "symbol",
      z: 1,
      symbolId: "arrow-filled-right",
      x: 100,
      y: 100,
      sizePx: 60,
      rotationDeg: 0,
      style: { color: "#FF0000" },
    };
    const { dispatch } = setupSelectedSymbol(sym);
    const handle = screen.getByTestId("anno-symbol-handle-br");
    fireEvent.pointerDown(handle, { button: 0, clientX: 130, clientY: 130 });
    fireEvent.pointerMove(handle, { clientX: 150, clientY: 140 });
    const call = dispatch.mock.calls.find(
      ([action]) => (action as { type: string }).type === "UPDATE_ANNOTATION",
    );
    expect(call).toBeDefined();
    const action = call![0] as {
      type: "UPDATE_ANNOTATION";
      annotationId: string;
      patch: Partial<SymbolAnnotation>;
    };
    expect(action.annotationId).toBe("sym-1");
    // Center is (100, 100); pointer is at (150, 140) → max(|50|, |40|) = 50, sizePx = 100.
    expect(action.patch.sizePx).toBe(100);
  });

  it("dragging the rotation handle dispatches UPDATE_ANNOTATION with a new rotationDeg", () => {
    const sym: SymbolAnnotation = {
      id: "sym-1",
      kind: "symbol",
      z: 1,
      symbolId: "arrow-filled-right",
      x: 100,
      y: 100,
      sizePx: 60,
      rotationDeg: 0,
      style: { color: "#FF0000" },
    };
    const { dispatch } = setupSelectedSymbol(sym);
    const handle = screen.getByTestId("anno-symbol-handle-rotate");
    fireEvent.pointerDown(handle, { button: 0, clientX: 100, clientY: 54 });
    fireEvent.pointerMove(handle, { clientX: 146, clientY: 100 });
    const call = dispatch.mock.calls.find(
      ([action]) => (action as { type: string }).type === "UPDATE_ANNOTATION",
    );
    expect(call).toBeDefined();
    const action = call![0] as {
      type: "UPDATE_ANNOTATION";
      annotationId: string;
      patch: Partial<SymbolAnnotation>;
    };
    expect(action.patch.rotationDeg).toBeCloseTo(90, 0);
  });

  it("rotation handle preserves the start rotation across a small move (no snap)", () => {
    const sym: SymbolAnnotation = {
      id: "sym-1",
      kind: "symbol",
      z: 1,
      symbolId: "arrow-filled-right",
      x: 100,
      y: 100,
      sizePx: 60,
      rotationDeg: 45,
      style: { color: "#FF0000" },
    };
    const { dispatch } = setupSelectedSymbol(sym);
    const handle = screen.getByTestId("anno-symbol-handle-rotate");
    fireEvent.pointerDown(handle, { button: 0, clientX: 100, clientY: 54 });
    // Toward the middle: a drag, but no turn.
    fireEvent.pointerMove(handle, { clientX: 100, clientY: 60 });
    const update = dispatch.mock.calls.find(
      ([a]) => (a as { type: string }).type === "UPDATE_ANNOTATION",
    );
    expect(update).toBeDefined();
    const action = update![0] as {
      type: "UPDATE_ANNOTATION";
      annotationId: string;
      patch: Partial<SymbolAnnotation>;
    };
    expect(action.patch.rotationDeg).toBeCloseTo(45, 0);
  });
});

describe("AnnotationInteractionLayer: multi-select gestures", () => {
  /** Two annos placed at known positions so hit-rect coords are predictable. */
  const FIG_TWO_SYMBOLS: Figure = {
    ...FIG,
    annotations: [
      symAnno("b1", { x: 25, y: 25, sizePx: 30 }),
      symAnno("b2", { x: 120, y: 120, sizePx: 40 }),
    ],
  };

  function setupSelectMode(opts?: {
    selectedIds?: ReadonlySet<string>;
    figure?: Figure;
  }): {
    dispatch: ReturnType<typeof vi.fn>;
    onSelectionChange: ReturnType<typeof vi.fn>;
  } {
    const dispatch = vi.fn();
    const onSelectionChange = vi.fn();
    render(
      <AnnotationInteractionLayer
        activeTool="select"
        symbolId="arrow-filled-right"
        nextBarLength={ANY_LENGTH}
        onNextBarLengthChange={() => {}}
        figure={opts?.figure ?? FIG_TWO_SYMBOLS}
        panelRectsById={new Map()}
        imagesById={new Map()}
        cssW={200}
        cssH={200}
        figurePxW={200}
        figurePxH={200}
        selectedAnnotationIds={opts?.selectedIds ?? new Set()}
        onSelectionChange={onSelectionChange}
        onEditingChange={() => {}}
        dispatch={dispatch}
      />,
    );
    return { dispatch, onSelectionChange };
  }

  it("plain click on an anno replaces the selection with just that id", () => {
    const { onSelectionChange } = setupSelectMode({
      selectedIds: new Set(["b2"]),
    });
    fireEvent.pointerDown(screen.getByTestId("anno-hit-b1"), {
      button: 0,
      clientX: 25,
      clientY: 25,
    });
    expect(onSelectionChange).toHaveBeenCalledWith(new Set(["b1"]));
  });

  it("shift-click on an unselected anno adds it to the selection", () => {
    const { onSelectionChange } = setupSelectMode({
      selectedIds: new Set(["b2"]),
    });
    fireEvent.pointerDown(screen.getByTestId("anno-hit-b1"), {
      button: 0,
      clientX: 25,
      clientY: 25,
      shiftKey: true,
    });
    expect(onSelectionChange).toHaveBeenCalledWith(new Set(["b2", "b1"]));
  });

  it("shift-click on an already-selected anno removes it from the selection", () => {
    const { onSelectionChange } = setupSelectMode({
      selectedIds: new Set(["b1", "b2"]),
    });
    const hit = screen.getByTestId("anno-hit-b1");
    const press = { button: 0, clientX: 25, clientY: 25, shiftKey: true };
    fireEvent.pointerDown(hit, press);
    // It could still become a drag without snapping.
    expect(onSelectionChange).not.toHaveBeenCalled();
    fireEvent.pointerUp(hit, press);
    expect(onSelectionChange).toHaveBeenCalledWith(new Set(["b2"]));
  });

  it("clicking an already-selected anno (multi-select) does NOT collapse to single-select", () => {
    const { onSelectionChange } = setupSelectMode({
      selectedIds: new Set(["b1", "b2"]),
    });
    fireEvent.pointerDown(screen.getByTestId("anno-hit-b1"), {
      button: 0,
      clientX: 25,
      clientY: 25,
    });
    expect(onSelectionChange).not.toHaveBeenCalled();
  });

  it("renders chrome for every selected annotation when > 1 is selected", () => {
    setupSelectMode({ selectedIds: new Set(["b1", "b2"]) });
    expect(screen.queryByTestId("anno-selection-chrome-b1")).not.toBeNull();
    expect(screen.queryByTestId("anno-selection-chrome-b2")).not.toBeNull();
    expect(screen.queryByTestId("anno-group-bbox")).not.toBeNull();
  });

  it("does not render the group bbox when only one is selected", () => {
    setupSelectMode({ selectedIds: new Set(["b1"]) });
    expect(screen.queryByTestId("anno-group-bbox")).toBeNull();
    expect(screen.queryByTestId("anno-selection-chrome-b1")).not.toBeNull();
  });

  it("dragging one of N selected annos translates every selected anno by the same delta", () => {
    const { dispatch } = setupSelectMode({
      selectedIds: new Set(["b1", "b2"]),
    });
    fireEvent.pointerDown(screen.getByTestId("anno-hit-b1"), {
      button: 0,
      clientX: 25,
      clientY: 25,
    });
    fireEvent.pointerMove(screen.getByTestId("anno-hit-b1"), {
      clientX: 40,
      clientY: 35,
    });
    // Two UPDATE_ANNOTATION calls, one per selected anno, with matching delta (15, 10).
    const updates = dispatch.mock.calls
      .map(
        ([a]) =>
          a as {
            type: string;
            annotationId?: string;
            patch?: { x?: number; y?: number };
          },
      )
      .filter((a) => a.type === "UPDATE_ANNOTATION");
    expect(updates).toHaveLength(2);
    const byId = new Map(updates.map((u) => [u.annotationId, u.patch]));
    // Symbol annotations' x,y is the center; both move by the same delta.
    expect(byId.get("b1")).toMatchObject({ x: 40, y: 35 });
    expect(byId.get("b2")).toMatchObject({ x: 135, y: 130 });
  });

  it("clicking empty backdrop with no movement clears the selection", () => {
    const { onSelectionChange } = setupSelectMode({
      selectedIds: new Set(["b1", "b2"]),
    });
    const backdrop = screen.getByTestId("annotation-backdrop");
    fireEvent.pointerDown(backdrop, { button: 0, clientX: 5, clientY: 5 });
    fireEvent.pointerUp(backdrop, { clientX: 5, clientY: 5 });
    expect(onSelectionChange).toHaveBeenCalledWith(new Set());
  });

  it("shift-click on empty backdrop preserves the existing selection", () => {
    const { onSelectionChange } = setupSelectMode({
      selectedIds: new Set(["b1", "b2"]),
    });
    const backdrop = screen.getByTestId("annotation-backdrop");
    fireEvent.pointerDown(backdrop, {
      button: 0,
      clientX: 5,
      clientY: 5,
      shiftKey: true,
    });
    fireEvent.pointerUp(backdrop, { clientX: 5, clientY: 5, shiftKey: true });
    expect(onSelectionChange).not.toHaveBeenCalled();
  });

  it("dragging on empty space does NOT select annotations (drag is a view pan)", () => {
    // Marquee area-selection was removed: a drag on the backdrop pans the
    // view (handled by useCanvasZoom) and must not select anything.
    const { onSelectionChange } = setupSelectMode();
    const backdrop = screen.getByTestId("annotation-backdrop");
    fireEvent.pointerDown(backdrop, { button: 0, clientX: 5, clientY: 5 });
    fireEvent.pointerMove(backdrop, { clientX: 160, clientY: 160 });
    fireEvent.pointerUp(backdrop, { clientX: 160, clientY: 160 });
    expect(onSelectionChange).not.toHaveBeenCalled();
  });

  it("dragging on empty space does NOT clear an existing selection", () => {
    // The user's complaint: dragging to pan shouldn't disturb selection.
    const { onSelectionChange } = setupSelectMode({
      selectedIds: new Set(["b2"]),
    });
    const backdrop = screen.getByTestId("annotation-backdrop");
    fireEvent.pointerDown(backdrop, { button: 0, clientX: 5, clientY: 5 });
    fireEvent.pointerMove(backdrop, { clientX: 160, clientY: 160 });
    fireEvent.pointerUp(backdrop, { clientX: 160, clientY: 160 });
    expect(onSelectionChange).not.toHaveBeenCalled();
  });
});

describe("AnnotationInteractionLayer: letter selection (spec 08)", () => {
  /**
   * Figure with a single panel + one derived letter annotation, with letters
   * enabled in the global style so the layer renders a hit-rect for it.
   */
  const FIG_WITH_LETTER: Figure = {
    canvas: { widthPx: 200, heightPx: 200, background: "#FFF" },
    grid: { rows: 1, cols: 1, gutterPx: 0, gutterColor: "#FFF" },
    panels: [
      {
        panelId: "p1",
        row: 0,
        col: 0,
        kind: "placeholder",
        label: "",
        rowSpan: 1,
        colSpan: 1,
      },
    ],
    annotations: [
      { id: "letter:p1", kind: "letter", panelId: "p1", z: 0, text: "A" },
    ],
    globalStyle: DEFAULT_GLOBAL_STYLE,
  };

  function setupLetter(opts?: { selectedIds?: ReadonlySet<string> }): {
    onSelectionChange: ReturnType<typeof vi.fn>;
  } {
    const onSelectionChange = vi.fn();
    const panelRect: PanelRect = { x: 0, y: 0, w: 200, h: 200 };
    render(
      <AnnotationInteractionLayer
        activeTool="select"
        symbolId="arrow-filled-right"
        nextBarLength={ANY_LENGTH}
        onNextBarLengthChange={() => {}}
        figure={FIG_WITH_LETTER}
        panelRectsById={new Map([["p1", panelRect]])}
        imagesById={new Map()}
        cssW={200}
        cssH={200}
        figurePxW={200}
        figurePxH={200}
        selectedAnnotationIds={opts?.selectedIds ?? new Set()}
        onSelectionChange={onSelectionChange}
        onEditingChange={() => {}}
        dispatch={vi.fn()}
      />,
    );
    return { onSelectionChange };
  }

  it("renders a hit-rect for derived letters", () => {
    setupLetter();
    expect(screen.getByTestId("anno-hit-letter:p1")).toBeDefined();
  });

  it("plain click on a letter replaces selection with the letter id", () => {
    const { onSelectionChange } = setupLetter();
    const hit = screen.getByTestId("anno-hit-letter:p1");
    fireEvent.pointerDown(hit, { button: 0, clientX: 5, clientY: 5 });
    expect(onSelectionChange).toHaveBeenCalledWith(new Set(["letter:p1"]));
  });

  it("shift-click toggles a letter in the existing selection", () => {
    const { onSelectionChange } = setupLetter({
      selectedIds: new Set(["someAnno"]),
    });
    const hit = screen.getByTestId("anno-hit-letter:p1");
    fireEvent.pointerDown(hit, {
      button: 0,
      clientX: 5,
      clientY: 5,
      shiftKey: true,
    });
    expect(onSelectionChange).toHaveBeenCalledWith(
      new Set(["someAnno", "letter:p1"]),
    );
  });
});

describe("AnnotationInteractionLayer: a double-click on a label", () => {
  const BLANK = initialFigureState();
  const PANEL = BLANK.panels[0]!.id;
  const STATE: FigureState = {
    ...BLANK,
    pool: [
      {
        ...image("img"),
        calibration: { unit: "um", pixelsPerUnit: 1, source: "manual" },
      },
    ],
    panels: [
      { ...BLANK.panels[0]!, imageId: "img", transform: DEFAULT_TRANSFORM },
    ],
    annotations: [
      label("text", 100, 100),
      symAnno("ring", { x: 200, y: 200 }),
      {
        id: "bar",
        kind: "scalebar",
        z: 2,
        panelId: PANEL,
        lengthValue: 20,
        lengthUnit: "um",
      },
    ],
  };

  it.each([
    ["text", "anno-hit-text", "text"],
    ["symbol", "anno-hit-ring", "ring"],
    ["scale bar", "anno-hit-bar", "bar"],
    ["letter", `anno-hit-letter:${PANEL}`, `letter:${PANEL}`],
    // They lie on the corners of the symbol.
    ["symbol's corner", "anno-symbol-handle-br", "ring"],
    ["symbol's rotation handle", "anno-symbol-handle-rotate", "ring"],
  ])("opens the %s, and not the picture below", (_, testId, id) => {
    const onOpenLabel = vi.fn();
    const onPanelDoubleClick = vi.fn();
    const { figure, panelRectsById, imagesById } = hitFigure(STATE);
    render(
      <AnnotationInteractionLayer
        activeTool="select"
        symbolId="arrow-filled-right"
        nextBarLength={ANY_LENGTH}
        onNextBarLengthChange={() => {}}
        figure={figure}
        panelRectsById={panelRectsById}
        imagesById={new Map(imagesById)}
        cssW={800}
        cssH={600}
        figurePxW={800}
        figurePxH={600}
        selectedAnnotationIds={new Set(["ring"])}
        onSelectionChange={() => {}}
        dispatch={vi.fn()}
        onOpenLabel={onOpenLabel}
        onPanelDoubleClick={onPanelDoubleClick}
      />,
    );
    fireEvent.doubleClick(screen.getByTestId(testId), {
      clientX: 110,
      clientY: 110,
    });
    expect(onOpenLabel.mock.calls).toEqual([[id]]);
    expect(onPanelDoubleClick).not.toHaveBeenCalled();
  });
});

describe("AnnotationInteractionLayer: the areas of a left-click", () => {
  const IMAGE: ImagePoolItem = {
    id: "img",
    filename: "x.png",
    filePath: "/x.png",
    mime: "image/png",
    width: 400,
    height: 300,
    bitDepth: 8,
    calibration: { unit: "um", pixelsPerUnit: 1, source: "manual" },
  };
  const LABEL: TextAnnotation = {
    id: "label",
    kind: "text",
    z: 5,
    x: 30,
    y: 30,
    text: "abc",
  };
  const BAR: ScaleBarAnnotation = {
    id: "bar",
    kind: "scalebar",
    z: 10,
    panelId: "p1",
    lengthValue: 5,
    lengthUnit: "um",
  };
  // Each of the first three objects overlaps the next one once they are small
  // on the screen, and the label is painted on top though it comes first.
  const STATE: FigureState = {
    ...initialFigureState(),
    rows: 1,
    cols: 1,
    layout: uniformLayoutFor(1, 1),
    pool: [IMAGE],
    panels: [
      {
        id: "p1",
        row: 0,
        col: 0,
        rowSpan: 1,
        colSpan: 1,
        imageId: "img",
        transform: DEFAULT_TRANSFORM,
      },
    ],
    annotations: [
      LABEL,
      symAnno("low", { x: 50, y: 50, sizePx: 16 }),
      symAnno("high", { x: 70, y: 60, sizePx: 16 }),
      BAR,
    ],
  };

  it.each([0.1, 0.2, 0.5, 1, 3])(
    "are those of a right-click at zoom %s",
    (zoom) => {
      const figure = deriveFigure(STATE, {
        canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
      });
      const panelRectsById = new Map([["p1", computePanelRects(figure)[0]!]]);
      const imagesById = new Map([["img", IMAGE]]);
      render(
        <AnnotationInteractionLayer
          activeTool="select"
          symbolId="arrow-filled-right"
          nextBarLength={ANY_LENGTH}
          onNextBarLengthChange={() => {}}
          figure={figure}
          panelRectsById={panelRectsById}
          imagesById={imagesById}
          cssW={800 * zoom}
          cssH={600 * zoom}
          figurePxW={800}
          figurePxH={600}
          selectedAnnotationIds={new Set()}
          onSelectionChange={() => {}}
          dispatch={vi.fn()}
        />,
      );
      const areas = screen.getAllByTestId(/^anno-hit-/).map((el) => ({
        id: el.dataset.testid!.replace("anno-hit-", ""),
        left: parseFloat(el.style.left),
        top: parseFloat(el.style.top),
        width: parseFloat(el.style.width),
        height: parseFloat(el.style.height),
      }));
      expect(areas).toHaveLength(5);
      // Later elements lie on top of earlier ones.
      areas.reverse();

      const found = new Set<string>();
      const step = Math.max(1, 4 * zoom);
      // Off the whole px, where an edge could go either way.
      for (let x = 0.37; x < 800 * zoom; x += step) {
        for (let y = 0.37; y < 600 * zoom; y += step) {
          const left = areas.find(
            (a) =>
              x >= a.left &&
              x <= a.left + a.width &&
              y >= a.top &&
              y <= a.top + a.height,
          )?.id;
          const { annotation, letterPanelId } = menuHitsAt(
            STATE,
            { figure, panelRectsById, imagesById },
            x / zoom,
            y / zoom,
            1 / zoom,
          );
          const right =
            annotation?.id ??
            (letterPanelId === null ? undefined : `letter:${letterPanelId}`);
          if (left !== right) {
            expect({ x, y, id: left }).toEqual({ x, y, id: right });
          }
          if (left !== undefined) found.add(left);
        }
      }
      expect(found.size).toBeGreaterThan(2);
    },
  );
});

describe("AnnotationInteractionLayer: alignment guidelines (spec 14)", () => {
  /**
   * Two symbols set up so that nudging b1 aligns its left edge with b2's left
   * edge. Symbols are center-anchored so we use bounds derived from sizePx/2.
   *
   *   b1: center (25, 25), sizePx 30 → x range 10..40
   *   b2: center (125, 125), sizePx 50 → x range 100..150
   */
  const FIG_TWO_FOR_SNAP: Figure = {
    canvas: { widthPx: 300, heightPx: 300, background: "#FFF" },
    grid: { rows: 1, cols: 1, gutterPx: 0, gutterColor: "#FFF" },
    panels: [],
    annotations: [
      symAnno("b1", { x: 25, y: 25, sizePx: 30 }),
      symAnno("b2", { x: 125, y: 125, sizePx: 50 }),
    ],
    globalStyle: LETTERS_OFF,
  };

  function setupSnap(): {
    dispatch: ReturnType<typeof vi.fn>;
  } {
    const dispatch = vi.fn();
    render(
      <AnnotationInteractionLayer
        activeTool="select"
        symbolId="arrow-filled-right"
        nextBarLength={ANY_LENGTH}
        onNextBarLengthChange={() => {}}
        figure={FIG_TWO_FOR_SNAP}
        panelRectsById={new Map()}
        imagesById={new Map()}
        cssW={300}
        cssH={300}
        figurePxW={300}
        figurePxH={300}
        selectedAnnotationIds={new Set(["b1"])}
        onSelectionChange={() => {}}
        onEditingChange={() => {}}
        dispatch={dispatch}
      />,
    );
    return { dispatch };
  }

  it("dragging b1 near b2's left edge shows an alignment guideline", () => {
    const { dispatch } = setupSnap();
    // Move b1's center close enough to align its left edge with b2's left
    // edge (b2 center 125, sizePx 50 → left edge at 100; b1 sizePx 30 →
    // x_center to match must be 115). We don't depend on the exact snap
    // tolerance value here — the guideline appearance is the contract.
    fireEvent.pointerDown(screen.getByTestId("anno-hit-b1"), {
      button: 0,
      clientX: 25,
      clientY: 25,
    });
    fireEvent.pointerMove(screen.getByTestId("anno-hit-b1"), {
      clientX: 116,
      clientY: 25,
    });
    expect(dispatch.mock.calls.length).toBeGreaterThan(0);
    expect(screen.queryByTestId("anno-guidelines")).not.toBeNull();
    const lines = screen.getAllByTestId("anno-guideline");
    expect(lines.some((l) => l.getAttribute("data-axis") === "x")).toBe(true);
  });

  it("guidelines disappear on pointerup", () => {
    setupSnap();
    fireEvent.pointerDown(screen.getByTestId("anno-hit-b1"), {
      button: 0,
      clientX: 25,
      clientY: 25,
    });
    fireEvent.pointerMove(screen.getByTestId("anno-hit-b1"), {
      clientX: 116,
      clientY: 25,
    });
    expect(screen.queryByTestId("anno-guidelines")).not.toBeNull();
    fireEvent.pointerUp(screen.getByTestId("anno-hit-b1"), {
      clientX: 116,
      clientY: 25,
    });
    expect(screen.queryByTestId("anno-guidelines")).toBeNull();
  });

  it("dragging far from any other anno produces no guidelines", () => {
    setupSnap();
    fireEvent.pointerDown(screen.getByTestId("anno-hit-b1"), {
      button: 0,
      clientX: 25,
      clientY: 25,
    });
    // Move b1 to (240, 240) — well clear of b2.
    fireEvent.pointerMove(screen.getByTestId("anno-hit-b1"), {
      clientX: 240,
      clientY: 240,
    });
    expect(screen.queryByTestId("anno-guidelines")).toBeNull();
  });
});

describe("AnnotationInteractionLayer: scale bar on uncalibrated panel", () => {
  const panelRectsById = new Map<string, PanelRect>([
    ["p-1", { x: 0, y: 0, w: 200, h: 200 }],
  ]);
  const uncalibrated = new Map<string, ImagePoolItem>([
    [
      "img-1",
      {
        id: "img-1",
        filename: "x.png",
        filePath: "/tmp/x.png",
        mime: "image/png",
        width: 100,
        height: 100,
        bitDepth: 8,
      },
    ],
  ]);
  const figureWithImage: Figure = {
    ...FIG,
    panels: [
      {
        panelId: "p-1",
        row: 0,
        col: 0,
        kind: "image",
        imageId: "img-1",
        transform: {
          fit: "cover",
          zoom: 1,
          panX: 0,
          panY: 0,
          rotation: 0,
          flipH: false,
          flipV: false,
        },
      },
    ],
  };

  function renderScalebar(
    onRequestCalibration: (i: string, p: string) => void,
  ) {
    render(
      <AnnotationInteractionLayer
        activeTool="scalebar"
        symbolId="arrow-filled-right"
        nextBarLength={ANY_LENGTH}
        onNextBarLengthChange={() => {}}
        figure={figureWithImage}
        panelRectsById={panelRectsById}
        imagesById={uncalibrated}
        cssW={200}
        cssH={200}
        figurePxW={200}
        figurePxH={200}
        selectedAnnotationIds={new Set()}
        onSelectionChange={() => {}}
        onEditingChange={() => {}}
        dispatch={vi.fn()}
        onRequestCalibration={onRequestCalibration}
      />,
    );
  }

  it("clicking an uncalibrated image panel requests calibration instead of dead-ending", () => {
    const onRequestCalibration = vi.fn();
    renderScalebar(onRequestCalibration);
    fireEvent.pointerDown(screen.getByTestId("annotation-layer"), {
      button: 0,
      clientX: 100,
      clientY: 100,
    });
    expect(onRequestCalibration).toHaveBeenCalledWith("img-1", "p-1", false);
  });
});

describe("AnnotationInteractionLayer: annotations on a calibrated image", () => {
  // Shown at twice its size, so CSS px are 2 × figure px.
  function renderLayer(
    activeTool: "select" | "scalebar",
    annotations: Figure["annotations"] = [],
    more: Partial<ComponentProps<typeof AnnotationInteractionLayer>> = {},
  ) {
    const layer = createRef<AnnotationLayerHandle>();
    const dispatch = vi.fn();
    const onSelectionChange = vi.fn();
    const onToolAutoReturn = vi.fn();
    const onNextBarLengthChange = vi.fn();
    const onPanelDoubleClick = vi.fn();
    render(
      <AnnotationInteractionLayer
        ref={layer}
        activeTool={activeTool}
        symbolId="arrow-filled-right"
        nextBarLength={ANY_LENGTH}
        onNextBarLengthChange={onNextBarLengthChange}
        figure={{
          ...FIG,
          annotations,
          panels: [
            {
              panelId: "p-1",
              row: 0,
              col: 0,
              kind: "image",
              imageId: "img-1",
              transform: DEFAULT_TRANSFORM,
            },
          ],
        }}
        panelRectsById={new Map([["p-1", { x: 0, y: 0, w: 200, h: 200 }]])}
        imagesById={
          new Map([
            [
              "img-1",
              {
                id: "img-1",
                filename: "x.png",
                filePath: "/tmp/x.png",
                mime: "image/png",
                width: 100,
                height: 100,
                bitDepth: 8,
                calibration: { unit: "um", pixelsPerUnit: 1, source: "manual" },
              },
            ],
          ])
        }
        cssW={400}
        cssH={400}
        figurePxW={200}
        figurePxH={200}
        selectedAnnotationIds={new Set()}
        onSelectionChange={onSelectionChange}
        dispatch={dispatch}
        onToolAutoReturn={onToolAutoReturn}
        onPanelDoubleClick={onPanelDoubleClick}
        {...more}
      />,
    );
    return {
      layer: layer.current!,
      dispatch,
      onSelectionChange,
      onToolAutoReturn,
      onNextBarLengthChange,
      onPanelDoubleClick,
    };
  }

  it("openTextAt opens the text field at the point, within the mouse's reach", async () => {
    const { layer, onPanelDoubleClick } = renderLayer("select");
    act(() => layer.openTextAt(50, 40));

    const input = screen.getByTestId("anno-text-input");
    const { left, top, pointerEvents } = getComputedStyle(input);
    expect([left, top, pointerEvents]).toEqual(["100px", "80px", "auto"]);
    await waitFor(() => expect(document.activeElement).toBe(input));

    // Selecting a word in it must not open Frame mode on the image below.
    fireEvent.doubleClick(input);
    expect(onPanelDoubleClick).not.toHaveBeenCalled();
  });

  it("leaving that field adds the label to the image and leaves the tool alone", () => {
    const { layer, dispatch, onSelectionChange, onToolAutoReturn } =
      renderLayer("select");
    act(() => layer.openTextAt(50, 40));
    const input = screen.getByTestId("anno-text-input");
    fireEvent.change(input, { target: { value: "Cell" } });
    fireEvent.blur(input);

    expect(dispatch.mock.calls).toEqual([
      [
        {
          type: "ADD_ANNOTATION",
          annotation: expect.objectContaining({
            text: "Cell",
            x: 50,
            y: 40,
            imageId: "img-1",
            panelId: "p-1",
          }) as TextAnnotation,
        },
      ],
    ]);
    // What the click hits is what it selects.
    expect(onSelectionChange).not.toHaveBeenCalled();
    expect(onToolAutoReturn).not.toHaveBeenCalled();
    expect(screen.queryByTestId("anno-text-input")).toBeNull();
  });

  const openBarPopover = () =>
    fireEvent.pointerDown(screen.getByTestId("annotation-layer"), {
      button: 0,
      clientX: 100,
      clientY: 100,
    });
  const addedBar = (more: Partial<ScaleBarAnnotation>) => [
    [
      {
        type: "ADD_ANNOTATION",
        annotation: expect.objectContaining({
          kind: "scalebar",
          panelId: "p-1",
          imageId: "img-1",
          ...more,
        }) as ScaleBarAnnotation,
      },
    ],
  ];

  it("the scale tool's Add places a bar of the typed length on the image", () => {
    const { dispatch, onToolAutoReturn, onNextBarLengthChange } =
      renderLayer("scalebar");
    openBarPopover();
    fireEvent.change(screen.getByTestId("anno-scalebar-length"), {
      target: { value: "35" },
    });
    fireEvent.click(screen.getByTestId("anno-scalebar-add"));

    expect(dispatch.mock.calls).toEqual(
      addedBar({ lengthValue: 35, lengthUnit: "um" }),
    );
    expect(onToolAutoReturn).toHaveBeenCalledOnce();
    // The next bar starts with this length.
    expect(onNextBarLengthChange).toHaveBeenCalledWith({
      lengthUnit: "um",
      lengthValue: 35,
    });
  });

  it("the scale tool offers a length that fits, and doesn't take it for a choice", () => {
    const { dispatch, onNextBarLengthChange } = renderLayer("scalebar");
    openBarPopover();
    // The picture is 100 µm wide.
    expect(
      screen.getByTestId<HTMLInputElement>("anno-scalebar-length").value,
    ).toBe("20");
    fireEvent.click(screen.getByTestId("anno-scalebar-add"));
    expect(dispatch.mock.calls).toEqual(
      addedBar({ lengthValue: 20, lengthUnit: "um" }),
    );
    expect(onNextBarLengthChange).not.toHaveBeenCalled();
  });

  it("a typed length that is too long is kept: the panel then says so", () => {
    const { dispatch } = renderLayer("scalebar");
    openBarPopover();
    fireEvent.change(screen.getByTestId("anno-scalebar-unit"), {
      target: { value: "mm" },
    });
    fireEvent.click(screen.getByTestId("anno-scalebar-add"));
    expect(dispatch.mock.calls).toEqual(
      addedBar({ lengthValue: 20, lengthUnit: "mm" }),
    );
  });

  // The picture covers 0–400 CSS px both ways, and the bar of 20 µm is 80 px
  // long, with its middle at 344, 372.
  it.each([
    ["a click", 1, 1, null],
    ["up", 0, -200, "tr"],
    ["to the left", -200, 0, "bl"],
    ["across", -200, -200, "tl"],
    ["within its corner", -50, -50, null],
  ])("a scale bar goes to the nearest corner: %s", (_way, dx, dy, corner) => {
    // Whether the corner is its own or the figure's.
    for (const style of [undefined, { corner: "br" as const }]) {
      dragBar(style, dx, dy, corner);
      cleanup();
    }
  });

  function dragBar(
    style: OwnScaleBarStyle | undefined,
    dx: number,
    dy: number,
    corner: string | null,
  ): void {
    const { dispatch } = renderLayer("select", [
      {
        id: "bar",
        kind: "scalebar",
        z: 10,
        panelId: "p-1",
        resolvedPanelId: "p-1",
        lengthValue: 20,
        lengthUnit: "um",
        ...(style === undefined ? {} : { style }),
      },
    ]);
    const area = screen.getByTestId("anno-hit-bar");
    const at = { button: 0, pointerId: 1 };
    fireEvent.pointerDown(area, { ...at, clientX: 344, clientY: 376 });
    fireEvent.pointerMove(area, {
      ...at,
      clientX: 344 + dx,
      clientY: 376 + dy,
    });
    fireEvent.pointerUp(area, { ...at, clientX: 344 + dx, clientY: 376 + dy });
    expect(dispatch.mock.calls).toEqual(
      corner === null
        ? []
        : [
            [
              {
                type: "SET_OWN_STYLE",
                ids: ["bar"],
                patch: { corner },
              },
            ],
          ],
    );
  }

  describe("the scale tool's window", () => {
    const length = () => screen.getByLabelText<HTMLInputElement>("Length");
    const unit = () => screen.getByLabelText<HTMLSelectElement>("Unit");

    it("adds the bar on Enter", async () => {
      const { dispatch, onToolAutoReturn } = renderLayer("scalebar");
      openBarPopover();
      await waitFor(() => expect(document.activeElement).toBe(length()));
      fireEvent.change(length(), { target: { value: "50" } });
      fireEvent.submit(length());
      expect(dispatch.mock.calls).toEqual(addedBar({ lengthValue: 50 }));
      expect(onToolAutoReturn).toHaveBeenCalledOnce();
      expect(screen.queryByLabelText("Length")).toBeNull();
    });

    it.each(["", "0"])("explains why a length of %j can't be used", (value) => {
      const { dispatch } = renderLayer("scalebar");
      openBarPopover();
      fireEvent.change(length(), { target: { value } });
      fireEvent.click(screen.getByRole("button", { name: "Add" }));
      expect(dispatch).not.toHaveBeenCalled();
      expect(screen.getByRole("alert").textContent).toBe(
        "Length must be a positive number.",
      );
    });

    it("a double-click in it doesn't reach the picture behind", () => {
      const { onPanelDoubleClick } = renderLayer("scalebar");
      openBarPopover();
      fireEvent.doubleClick(length());
      expect(onPanelDoubleClick).not.toHaveBeenCalled();
    });

    it("on an image without a scale offers px, when that is the tool's unit", () => {
      const px = { ...ANY_LENGTH, lengthUnit: "px" as const };
      const onRequestCalibration = vi.fn();
      const { dispatch } = renderLayer("scalebar", [], {
        nextBarLength: px,
        onRequestCalibration,
        imagesById: new Map([["img-1", image("img-1")]]),
      });
      openBarPopover();
      expect(onRequestCalibration).not.toHaveBeenCalled();
      expect(Array.from(unit().options, (o) => o.value)).toEqual(["px"]);
      fireEvent.submit(length());
      expect(dispatch.mock.calls).toEqual(
        // Of 200 px, a third at most.
        addedBar({ lengthValue: 50, lengthUnit: "px" }),
      );
    });

    it("lies inside the visible part of the canvas", () => {
      const rects: Record<string, Partial<DOMRect>> = {
        "canvas-pane": { left: 200, top: 100 },
        "scalebar-popover": { left: 550, top: 90, width: 220, height: 40 },
      };
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
        function (this: Element) {
          const {
            left = 0,
            top = 0,
            width = 0,
            height = 0,
          } = rects[this.className] ?? {};
          return new DOMRect(left, top, width, height);
        },
      );
      const pane = document.createElement("div");
      pane.className = "canvas-pane";
      Object.defineProperty(pane, "clientWidth", { value: 500 });
      Object.defineProperty(pane, "clientHeight", { value: 400 });
      document.body.append(pane);
      const view = render(
        <ScaleBarPopover
          x={350}
          y={0}
          offered={{ lengthValue: 20, lengthUnit: "um" }}
          units={LENGTH_UNITS}
          onAdd={vi.fn()}
          onCancel={vi.fn()}
        />,
        { container: pane },
      );
      const { left, top } = view.getByRole("dialog").style;
      // It would end at 770, and the pane ends at 700.
      expect([left, top]).toEqual([`${350 - 70 - 8}px`, "18px"]);

      // With the error it is taller, and the pane ends at 500.
      rects["scalebar-popover"] = {
        left: 472,
        top: 460,
        width: 220,
        height: 60,
      };
      fireEvent.change(view.getByLabelText("Length"), {
        target: { value: "" },
      });
      fireEvent.submit(view.getByLabelText("Length"));
      expect(view.getByRole("dialog").style.top).toBe(`${18 - 20 - 8}px`);
      vi.restoreAllMocks();
    });
  });
});
