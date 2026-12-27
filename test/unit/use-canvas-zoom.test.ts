// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import {
  useCanvasZoom,
  nextViewForZoomIn,
  nextViewForZoomOut,
  nextViewForActualSize,
  nextViewForPercent,
  deriveCss,
  ZOOM_STEP,
} from "../../src/renderer/hooks/useCanvasZoom";

const SOURCE = 4; // 4x source figure
const MODEL = { w: 800, h: 600 };

describe("useCanvasZoom pure helpers", () => {
  it("zoomIn multiplies by ZOOM_STEP and switches to free mode", () => {
    const v = nextViewForZoomIn({ zoom: 1, mode: "fit" }, SOURCE);
    expect(v.mode).toBe("free");
    expect(v.zoom).toBeCloseTo(ZOOM_STEP, 6);
  });

  it("zoomOut divides by ZOOM_STEP", () => {
    const v = nextViewForZoomOut({ zoom: 2, mode: "free" }, SOURCE);
    expect(v.zoom).toBeCloseTo(2 / ZOOM_STEP, 6);
  });

  it("zoomOut can descend below the display floor to reach the fit zoom", () => {
    // sourceScale 13.5 → display floor 1.35. A single step from just above the
    // fit floor (1.0 / 1.25 = 0.8) would clamp at 1.35 without a fit floor;
    // passing fitZoomFloor 0.9 lets it descend and clamp at 0.9 instead.
    const v = nextViewForZoomOut({ zoom: 1.0, mode: "free" }, 13.5, 0.9);
    expect(v.zoom).toBeCloseTo(0.9, 6);
    // Without the fit floor, the same step is clamped up to the display floor.
    const clamped = nextViewForZoomOut({ zoom: 1.0, mode: "free" }, 13.5);
    expect(clamped.zoom).toBeCloseTo(1.35, 6);
  });

  it("actualSize sets zoom to sourceScale (display 100%)", () => {
    const v = nextViewForActualSize(SOURCE);
    expect(v).toEqual({ zoom: SOURCE, mode: "free" });
  });

  it("setPercent maps display-% to zoom via sourceScale", () => {
    const v = nextViewForPercent(200, SOURCE);
    // 200% of source-100% → zoom = 2 * sourceScale = 8
    expect(v.zoom).toBeCloseTo(8, 6);
    expect(v.mode).toBe("free");
  });

  it("clamps zoom to the source-scaled bounds", () => {
    const v = nextViewForPercent(100000, SOURCE);
    expect(v.zoom).toBeCloseTo(8 * SOURCE, 6); // ZOOM_MAX * sourceScale
  });

  it("deriveCss returns model*zoom and the display percent", () => {
    const d = deriveCss(
      { zoom: SOURCE, mode: "free" },
      SOURCE,
      MODEL.w,
      MODEL.h,
    );
    expect(d.cssW).toBe(800 * SOURCE);
    expect(d.cssH).toBe(600 * SOURCE);
    expect(d.displayPct).toBe(100); // zoom === sourceScale
  });
});

describe("useCanvasZoom fit", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe(): void {}
        disconnect(): void {}
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  function fitIn(
    clientWidth: number,
    clientHeight: number,
    padding: string,
  ): { cssW: number; cssH: number } {
    const pane = document.createElement("section");
    pane.style.padding = padding;
    // jsdom has no layout. As in a browser, these sizes include the padding.
    Object.defineProperty(pane, "clientWidth", { value: clientWidth });
    Object.defineProperty(pane, "clientHeight", { value: clientHeight });
    const scrollRef = { current: pane };
    const figureRef = { current: null };
    const { result } = renderHook(() =>
      useCanvasZoom({
        scrollRef,
        figureRef,
        sourceScale: 5,
        modelW: 800,
        modelH: 600,
      }),
    );
    return result.current;
  }

  it("fits the figure inside the pane's padding, limited by the width", () => {
    const { cssW, cssH } = fitIn(848, 900, "24px");
    expect(cssW).toBeCloseTo(800, 6);
    expect(cssH).toBeCloseTo(600, 6);
  });

  it("fits the figure inside the pane's padding, limited by the height", () => {
    const { cssW, cssH } = fitIn(1200, 348, "24px");
    expect(cssH).toBeCloseTo(300, 6);
    expect(cssW).toBeCloseTo(400, 6);
  });

  it("fills a pane without padding", () => {
    expect(fitIn(1600, 1200, "0").cssW).toBeCloseTo(1600, 6);
  });
});

describe("useCanvasZoom keeps a spot in place", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe(): void {}
        disconnect(): void {}
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  const PANE = { left: 100, top: 50, width: 1000, height: 800 };
  const PADDING = 24;

  /**
   * jsdom has no layout: a figure in the middle of a pane that scrolls once it
   * is larger, laid out for the zoom of the last render, as in a browser.
   */
  function zoomed() {
    const pane = document.createElement("section");
    const figure = document.createElement("div");
    pane.style.padding = `${PADDING}px`;
    let size = { w: 0, h: 0 };
    const scroll = { x: 0, y: 0 };
    const room = (full: number, inner: number) =>
      Math.max(0, inner + 2 * PADDING - full);
    Object.defineProperties(pane, {
      clientWidth: { value: PANE.width },
      clientHeight: { value: PANE.height },
      scrollLeft: {
        get: () => scroll.x,
        set: (x: number) => {
          scroll.x = Math.min(Math.max(x, 0), room(PANE.width, size.w));
        },
      },
      scrollTop: {
        get: () => scroll.y,
        set: (y: number) => {
          scroll.y = Math.min(Math.max(y, 0), room(PANE.height, size.h));
        },
      },
    });
    pane.getBoundingClientRect = () =>
      new DOMRect(PANE.left, PANE.top, PANE.width, PANE.height);
    figure.getBoundingClientRect = () =>
      new DOMRect(
        PANE.left + Math.max(PADDING, (PANE.width - size.w) / 2) - scroll.x,
        PANE.top + Math.max(PADDING, (PANE.height - size.h) / 2) - scroll.y,
        size.w,
        size.h,
      );
    const scrollRef = { current: pane };
    const figureRef = { current: figure };
    const { result } = renderHook(() => {
      const zoom = useCanvasZoom({
        scrollRef,
        figureRef,
        sourceScale: 1,
        modelW: MODEL.w,
        modelH: MODEL.h,
      });
      size = { w: zoom.cssW, h: zoom.cssH };
      return zoom;
    });
    /** The spot of the figure, in its own px, that lies there on the screen. */
    const spotAt = (x: number, y: number): [number, number] => {
      const { left, top, width } = figure.getBoundingClientRect();
      const scale = MODEL.w / width;
      return [(x - left) * scale, (y - top) * scale];
    };
    return { zoom: () => result.current, spotAt, pane };
  }

  function expectSame(a: [number, number], b: [number, number]): void {
    expect(a[0]).toBeCloseTo(b[0], 6);
    expect(a[1]).toBeCloseTo(b[1], 6);
  }

  it("the one under the pointer, from Fit and further on", () => {
    const { zoom, spotAt } = zoomed();
    const pointer = [700, 520] as const;
    const spot = spotAt(...pointer);
    // Far enough that the figure passes the pane's edge at the first notch.
    for (let i = 0; i < 6; i++) {
      act(() => zoom().wheelZoom({ deltaY: -250, clientX: 700, clientY: 520 }));
      expectSame(spotAt(...pointer), spot);
    }
  });

  it("the one under the pointer, once a figure that fits can be scrolled", () => {
    const { zoom, spotAt, pane } = zoomed();
    const spot = spotAt(850, 700);
    const notch = () =>
      act(() => zoom().wheelZoom({ deltaY: -30, clientX: 850, clientY: 700 }));
    // While it fits it stays in the middle of the pane.
    notch();
    expect(spotAt(850, 700)[0]).not.toBeCloseTo(spot[0], 1);
    for (let i = 0; i < 20; i++) notch();
    expectSame(spotAt(850, 700), spot);
    // Another spot, when the view was moved meanwhile.
    act(() => {
      pane.scrollLeft -= 50;
    });
    const other = spotAt(850, 700);
    notch();
    expectSame(spotAt(850, 700), other);
  });

  it("the one under the pointer when notches come faster than the drawing", () => {
    const { zoom, spotAt } = zoomed();
    const spot = spotAt(700, 520);
    act(() => {
      for (let i = 0; i < 3; i++) {
        zoom().wheelZoom({ deltaY: -250, clientX: 700, clientY: 520 });
      }
    });
    expect(zoom().view.zoom).toBeCloseTo(Math.exp(3 * 250 * 0.0015), 6);
    expectSame(spotAt(700, 520), spot);
  });

  it("the one in the middle of the view, by the menu and the buttons", () => {
    const { zoom, spotAt, pane } = zoomed();
    const middle = [
      PANE.left + PANE.width / 2,
      PANE.top + PANE.height / 2,
    ] as const;
    const steps = [
      () => zoom().zoomIn(),
      () => zoom().setPercent(400),
      () => zoom().zoomOut(),
      () => zoom().setPercent(300),
    ];
    for (const step of steps) {
      act(step);
      expectSame(spotAt(...middle), [400, 300]);
    }
    act(() => {
      pane.scrollLeft += 120;
      pane.scrollTop -= 80;
    });
    const spot = spotAt(...middle);
    act(() => zoom().zoomIn());
    expectSame(spotAt(...middle), spot);
  });
});
