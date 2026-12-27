// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { useRef } from "react";
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { useKeyboardShortcuts } from "../../src/renderer/hooks/useKeyboardShortcuts";
import { useSpaceHeldState } from "../../src/renderer/interaction/InteractionContext";
import { useViewportGestures } from "../../src/renderer/interaction/useViewportGestures";
import { useFrameGestures } from "../../src/renderer/interaction/useFrameGestures";
import { Popover } from "../../src/renderer/components/Popover/Popover";
import { DocumentActiveContext } from "../../src/renderer/tabs/DocumentActiveContext";
import type { FigureAction } from "../../src/renderer/model/figure-actions";

afterEach(() => cleanup());

function key(k: string, code = k): KeyboardEvent {
  const ev = new KeyboardEvent("keydown", {
    key: k,
    code,
    bubbles: true,
    cancelable: true,
  });
  window.dispatchEvent(ev);
  return ev;
}

describe("background tabs ignore window-level input (design D15)", () => {
  it("useKeyboardShortcuts answers only while enabled (B15)", () => {
    const onEscape = vi.fn();
    const onMerge = vi.fn();
    const { rerender } = renderHook(
      ({ enabled }) =>
        useKeyboardShortcuts(
          { onMerge, onUnmerge: vi.fn(), onEscape },
          enabled,
        ),
      { initialProps: { enabled: false } },
    );
    key("Escape");
    key("m");
    expect(onEscape).not.toHaveBeenCalled();
    expect(onMerge).not.toHaveBeenCalled();
    rerender({ enabled: true });
    key("Escape");
    expect(onEscape).toHaveBeenCalledTimes(1);
  });

  it("useSpaceHeldState ignores Space while disabled and lets go when disabled mid-press (B15)", () => {
    const { result, rerender } = renderHook(
      ({ enabled }) => useSpaceHeldState(enabled),
      { initialProps: { enabled: true } },
    );
    act(() => {
      key(" ", "Space");
    });
    expect(result.current).toBe(true);
    rerender({ enabled: false });
    expect(result.current).toBe(false);
    act(() => {
      key(" ", "Space");
    });
    expect(result.current).toBe(false);
  });

  it("useViewportGestures attaches no wheel listener while disabled (B15)", () => {
    const el = document.createElement("section");
    document.body.appendChild(el);
    const onZoomWheel = vi.fn();
    renderHook(() =>
      useViewportGestures({
        scrollRef: { current: el },
        spaceHeld: false,
        frameMode: false,
        onZoomWheel,
        enabled: false,
      }),
    );
    const ev = new WheelEvent("wheel", {
      deltaY: 10,
      ctrlKey: true,
      cancelable: true,
    });
    el.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
    expect(onZoomWheel).not.toHaveBeenCalled();
  });

  it("useFrameGestures ignores the arrow keys while disabled (B15)", () => {
    const scrollEl = document.createElement("section");
    document.body.appendChild(scrollEl);
    const dispatch = vi.fn<(a: FigureAction) => void>();
    renderHook(() =>
      useFrameGestures({
        scrollRef: { current: scrollEl },
        wrapperRef: { current: scrollEl },
        target: {
          panelId: "p1",
          panelRect: { x: 0, y: 0, w: 100, h: 100 },
          transform: {
            fit: "contain",
            panX: 0,
            panY: 0,
            zoom: 2,
            rotation: 0,
            flipH: false,
            flipV: false,
          },
          imageW: 200,
          imageH: 200,
        },
        transformNow: () => undefined,
        spaceHeld: false,
        toolArmed: false,
        figurePxW: 800,
        figurePxH: 600,
        cssW: 800,
        cssH: 600,
        dispatch,
        onCommit: vi.fn(),
        onExit: vi.fn(),
        onClickBeside: vi.fn(),
        enabled: false,
      }),
    );
    const ev = key("ArrowRight");
    expect(ev.defaultPrevented).toBe(false);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("a Popover in a background document leaves Esc alone (B15)", () => {
    const onClose = vi.fn();
    function Harness(): JSX.Element {
      const anchorRef = useRef<HTMLButtonElement>(null);
      return (
        <DocumentActiveContext.Provider value={false}>
          <button ref={anchorRef} type="button">
            Anchor
          </button>
          <Popover anchorRef={anchorRef} open onClose={onClose} label="P">
            <span>Inside</span>
          </Popover>
        </DocumentActiveContext.Provider>
      );
    }
    render(<Harness />);
    const bubbled = vi.fn();
    window.addEventListener("keydown", bubbled);
    key("Escape");
    window.removeEventListener("keydown", bubbled);
    expect(onClose).not.toHaveBeenCalled();
    expect(bubbled).toHaveBeenCalledTimes(1);
  });
});
