// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { SelectedPanelHandles } from "../../src/renderer/components/Grid/SelectedPanelHandles";
import { uniformLayoutFor } from "../../src/renderer/model/grid-layout";

// jsdom doesn't ship PointerEvent; polyfill with MouseEvent so clientX/Y
// pass through and React routes the event to its synthetic system.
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

afterEach(() => cleanup());

const LAYOUT = uniformLayoutFor(2, 2);

function renderHandles(onResizeFreeform = vi.fn(), onCommit = vi.fn()) {
  render(
    <SelectedPanelHandles
      panelId="p1"
      panelRect={{ x: 0, y: 0, w: 200, h: 200 }}
      layout={LAYOUT}
      figurePxW={800}
      figurePxH={600}
      cssW={800}
      cssH={600}
      onResizeFreeform={onResizeFreeform}
      onCommit={onCommit}
    />,
  );
  return { onResizeFreeform, onCommit };
}

describe("SelectedPanelHandles — corner resize on SELECTED panels", () => {
  it("renders four corner handles, each stamped data-interactive", () => {
    renderHandles();
    for (const corner of ["tl", "tr", "bl", "br"]) {
      const h = screen.getByTestId(`corner-handle-${corner}`);
      expect(h.getAttribute("data-interactive")).toBe("true");
    }
    // The container itself is hit-transparent.
    expect(
      screen.getByTestId("selected-panel-handles").style.pointerEvents,
    ).toBe("none");
  });

  it("a drag gives the way from its start, and the layout at that time", () => {
    const { onResizeFreeform, onCommit } = renderHandles();
    const handle = screen.getByTestId("corner-handle-br");
    const at = (clientX: number, clientY: number) => ({
      pointerId: 1,
      clientX,
      clientY,
      button: 0,
    });
    fireEvent.pointerDown(handle, at(100, 100));
    fireEvent.pointerMove(handle, at(102, 101));
    expect(onResizeFreeform).not.toHaveBeenCalled();
    fireEvent.pointerMove(handle, at(130, 120));
    fireEvent.pointerMove(handle, at(100, 100));
    fireEvent.pointerUp(handle, at(100, 100));
    expect(onResizeFreeform.mock.calls).toEqual([
      ["br", 30, 20, LAYOUT],
      ["br", 0, 0, LAYOUT],
    ]);
    expect(onCommit).toHaveBeenCalledOnce();
  });
});
