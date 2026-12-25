// @vitest-environment jsdom
/**
 * Regression: image drops onto the canvas were silently swallowed because
 * AnnotationInteractionLayer sat on top of GridCells (zIndex: 3) with
 * `pointerEvents: "auto"` (or a full-area select-mode backdrop) and no drag
 * handlers — so the browser's "no droppable target" branch ran and the
 * panel's onDrop never fired. The fix forwards drag-over/drop events from
 * the annotation layer to a panel hit-tested via panelRectsById.
 */

import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen, fireEvent, createEvent } from "@testing-library/react";
import { AnnotationInteractionLayer } from "../../src/renderer/components/Annotations/AnnotationInteractionLayer";
import type { Figure } from "../../src/renderer/model/types";
import { DEFAULT_GLOBAL_STYLE } from "../../src/renderer/model/global-style";
import type { PanelRect } from "../../src/renderer/render/coords";
import { DRAG_MIME, serializeDrag } from "../../src/renderer/dnd/drag-payload";
import { initialDefaultSymbolStyle } from "../../src/renderer/model/default-symbol-style";
import { initialDefaultTextStyle } from "../../src/renderer/model/default-text-style";
import { initialDefaultScalebarStyle } from "../../src/renderer/model/default-scalebar-style";

const DEFAULT_PICKER = initialDefaultSymbolStyle();
const DEFAULT_TEXT = initialDefaultTextStyle();
const DEFAULT_SCALEBAR = initialDefaultScalebarStyle();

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

// One panel covering the full 200×200 figure. Its rect is in figure-px.
const PANEL_ID = "panel-A";
const PANEL_RECTS: Map<string, PanelRect> = new Map([
  [PANEL_ID, { x: 0, y: 0, w: 200, h: 200 }],
]);

function setup(activeTool: "select" | "text" = "select"): {
  onImageDrop: ReturnType<typeof vi.fn>;
} {
  const onImageDrop = vi.fn();
  render(
    <AnnotationInteractionLayer
      activeTool={activeTool}
      defaultSymbolStyle={DEFAULT_PICKER}
      defaultTextStyle={DEFAULT_TEXT}
      defaultScalebarStyle={DEFAULT_SCALEBAR}
      onDefaultScalebarStyleChange={vi.fn()}
      figure={FIG}
      panelRectsById={PANEL_RECTS}
      imagesById={new Map()}
      cssW={200}
      cssH={200}
      figurePxW={200}
      figurePxH={200}
      selectedAnnotationIds={new Set()}
      onSelectionChange={() => {}}
      onEditingChange={() => {}}
      dispatch={vi.fn()}
      onImageDrop={onImageDrop}
    />,
  );
  // Stub the layer's bounding rect so clientX/Y math maps to figure-px.
  const layer = screen.getByTestId("annotation-layer");
  layer.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      right: 200,
      bottom: 200,
      width: 200,
      height: 200,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
  return { onImageDrop };
}

function imageDataTransfer(panelId: string): {
  types: string[];
  getData: (mime: string) => string;
  setData: () => void;
  dropEffect: string;
  effectAllowed: string;
} {
  const payload = serializeDrag({ kind: "panel", panelId });
  return {
    types: [DRAG_MIME],
    getData: (mime: string) => (mime === DRAG_MIME ? payload : ""),
    setData: () => {},
    dropEffect: "none",
    effectAllowed: "all",
  };
}

// jsdom's `fireEvent.drop({ clientX, ... })` does NOT propagate clientX/Y onto
// the native DragEvent (the underlying constructor in jsdom drops them). Build
// the event explicitly via createEvent.* and set the properties as own
// properties so React's synthetic-event layer reads them through.
function dispatchDrag(
  el: HTMLElement,
  type: "dragOver" | "drop",
  clientX: number,
  clientY: number,
  dataTransfer:
    | ReturnType<typeof imageDataTransfer>
    | { types: string[]; getData: () => string },
): void {
  const ev =
    type === "dragOver" ? createEvent.dragOver(el) : createEvent.drop(el);
  Object.defineProperty(ev, "clientX", { get: () => clientX });
  Object.defineProperty(ev, "clientY", { get: () => clientY });
  Object.defineProperty(ev, "dataTransfer", { get: () => dataTransfer });
  fireEvent(el, ev);
}

describe("AnnotationInteractionLayer: image drag passthrough", () => {
  it("forwards an image drop to onImageDrop with the panel id under the cursor (select tool)", () => {
    const { onImageDrop } = setup("select");
    const layer = screen.getByTestId("annotation-layer");

    const dt = imageDataTransfer("from-1");
    // dragover MUST be preventDefault'd somewhere on the path or the browser
    // rejects the drop. Asserting that onImageDrop fires on drop is sufficient
    // to prove the layer is forwarding correctly.
    dispatchDrag(layer, "dragOver", 100, 100, dt);
    dispatchDrag(layer, "drop", 100, 100, dt);

    expect(onImageDrop).toHaveBeenCalledTimes(1);
    expect(onImageDrop).toHaveBeenCalledWith({
      from: { kind: "panel", panelId: "from-1" },
      targetPanelId: PANEL_ID,
    });
  });

  it("forwards an image drop in a creation tool too (text)", () => {
    const { onImageDrop } = setup("text");
    const layer = screen.getByTestId("annotation-layer");

    const dt = imageDataTransfer("from-2");
    dispatchDrag(layer, "dragOver", 50, 50, dt);
    dispatchDrag(layer, "drop", 50, 50, dt);

    expect(onImageDrop).toHaveBeenCalledTimes(1);
    expect(onImageDrop).toHaveBeenCalledWith({
      from: { kind: "panel", panelId: "from-2" },
      targetPanelId: PANEL_ID,
    });
  });

  it("ignores non-mosaic drags (no DRAG_MIME on dataTransfer)", () => {
    const { onImageDrop } = setup("select");
    const layer = screen.getByTestId("annotation-layer");

    const foreignDt = {
      types: ["text/plain"],
      getData: () => "hello",
    };
    dispatchDrag(layer, "dragOver", 100, 100, foreignDt);
    dispatchDrag(layer, "drop", 100, 100, foreignDt);

    expect(onImageDrop).not.toHaveBeenCalled();
  });

  it("dragleave does NOT clear the hover mid-drag (flicker guard)", () => {
    // The native drag arbitrates the target between the annotation backdrop
    // (inside the layer) and the GridCells panel underneath (a SIBLING layer)
    // on every event, even with a stationary cursor. Each swing to the panel
    // fires dragleave on the layer with a relatedTarget it doesn't contain.
    // If that cleared the hover, the preview would toggle target→null→target =
    // flicker. dragover is the sole source of hover truth; dragleave must not
    // clear (drop/dragend do the real clear via dragSource going null).
    const onImageDragHoverChange = vi.fn();
    render(
      <AnnotationInteractionLayer
        activeTool="select"
        defaultSymbolStyle={DEFAULT_PICKER}
        defaultTextStyle={DEFAULT_TEXT}
        defaultScalebarStyle={DEFAULT_SCALEBAR}
        onDefaultScalebarStyleChange={vi.fn()}
        figure={FIG}
        panelRectsById={PANEL_RECTS}
        imagesById={new Map()}
        cssW={200}
        cssH={200}
        figurePxW={200}
        figurePxH={200}
        selectedAnnotationIds={new Set()}
        onSelectionChange={() => {}}
        onEditingChange={() => {}}
        dispatch={vi.fn()}
        onImageDrop={vi.fn()}
        onImageDragHoverChange={onImageDragHoverChange}
      />,
    );
    const layers = screen.getAllByTestId("annotation-layer");
    const layer = layers[layers.length - 1]!;
    // A sibling element the layer does not contain (mimics a GridCells panel).
    const sibling = document.createElement("div");
    document.body.appendChild(sibling);
    const ev = createEvent.dragLeave(layer);
    Object.defineProperty(ev, "relatedTarget", { get: () => sibling });
    fireEvent(layer, ev);
    expect(onImageDragHoverChange).not.toHaveBeenCalledWith(null);
  });

  it("does not fire onImageDrop when the cursor is outside every panel rect", () => {
    // Tighten panel rect so (190,190) is outside it.
    const tightRects: Map<string, PanelRect> = new Map([
      [PANEL_ID, { x: 0, y: 0, w: 100, h: 100 }],
    ]);
    const onImageDrop = vi.fn();
    render(
      <AnnotationInteractionLayer
        activeTool="select"
        defaultSymbolStyle={DEFAULT_PICKER}
        defaultTextStyle={DEFAULT_TEXT}
        defaultScalebarStyle={DEFAULT_SCALEBAR}
        onDefaultScalebarStyleChange={vi.fn()}
        figure={FIG}
        panelRectsById={tightRects}
        imagesById={new Map()}
        cssW={200}
        cssH={200}
        figurePxW={200}
        figurePxH={200}
        selectedAnnotationIds={new Set()}
        onSelectionChange={() => {}}
        onEditingChange={() => {}}
        dispatch={vi.fn()}
        onImageDrop={onImageDrop}
      />,
    );
    const layer = screen.getByTestId("annotation-layer");
    layer.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: 200,
        bottom: 200,
        width: 200,
        height: 200,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    const dt = imageDataTransfer("img-3");
    dispatchDrag(layer, "dragOver", 190, 190, dt);
    dispatchDrag(layer, "drop", 190, 190, dt);

    expect(onImageDrop).not.toHaveBeenCalled();
  });
});
