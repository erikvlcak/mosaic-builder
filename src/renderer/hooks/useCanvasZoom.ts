import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { RefObject } from "react";
import {
  clampViewZoom,
  fitZoom,
  zoomToCssSize,
} from "../render/view-transform";

export const ZOOM_STEP = 1.25;

export interface ViewTransform {
  zoom: number;
  mode: "fit" | "free";
}

// --- Pure state transitions (unit-tested; no DOM) ---------------------------

export function nextViewForZoomIn(
  v: ViewTransform,
  sourceScale: number,
  fitZoomFloor = Infinity,
): ViewTransform {
  return {
    zoom: clampViewZoom(v.zoom * ZOOM_STEP, sourceScale, fitZoomFloor),
    mode: "free",
  };
}

export function nextViewForZoomOut(
  v: ViewTransform,
  sourceScale: number,
  fitZoomFloor = Infinity,
): ViewTransform {
  return {
    zoom: clampViewZoom(v.zoom / ZOOM_STEP, sourceScale, fitZoomFloor),
    mode: "free",
  };
}

export function nextViewForActualSize(sourceScale: number): ViewTransform {
  return { zoom: sourceScale, mode: "free" };
}

export function nextViewForPercent(
  pct: number,
  sourceScale: number,
  fitZoomFloor = Infinity,
): ViewTransform {
  return {
    zoom: clampViewZoom((pct / 100) * sourceScale, sourceScale, fitZoomFloor),
    mode: "free",
  };
}

export function deriveCss(
  v: ViewTransform,
  sourceScale: number,
  modelW: number,
  modelH: number,
): { cssW: number; cssH: number; displayPct: number } {
  const { cssW, cssH } = zoomToCssSize(v.zoom, modelW, modelH);
  const displayPct = Math.round((100 * v.zoom) / sourceScale);
  return { cssW, cssH, displayPct };
}

/** The pane's size without its padding, which `clientWidth` includes. */
function contentSize(pane: HTMLElement): [width: number, height: number] {
  const s = getComputedStyle(pane);
  const px = (length: string): number => parseFloat(length) || 0;
  return [
    pane.clientWidth - px(s.paddingLeft) - px(s.paddingRight),
    pane.clientHeight - px(s.paddingTop) - px(s.paddingBottom),
  ];
}

// --- The hook ---------------------------------------------------------------

/** A place on the screen. */
interface ScreenPoint {
  x: number;
  y: number;
  /** The middle of the view, which moves when scroll bars come or go. */
  isMiddle?: boolean;
}

/** A spot of the figure, as shares of it, and where on the screen it stays. */
interface Anchor extends ScreenPoint {
  u: number;
  v: number;
}

/**
 * The spot of the figure at a place on the screen. While the figure fits the
 * pane it can't be scrolled, so a zoom moves the spot off the pointer. The next
 * one goes on with that spot, unless the pointer or the view was moved.
 */
function anchorAt(
  at: ScreenPoint,
  figure: DOMRect,
  kept: { anchor: Anchor; figure: DOMRect } | null,
): Anchor {
  if (
    kept !== null &&
    kept.anchor.x === at.x &&
    kept.anchor.y === at.y &&
    kept.figure.left === figure.left &&
    kept.figure.top === figure.top &&
    kept.figure.width === figure.width
  ) {
    return kept.anchor;
  }
  return {
    ...at,
    u: (at.x - figure.left) / figure.width,
    v: (at.y - figure.top) / figure.height,
  };
}

export interface CanvasZoom {
  view: ViewTransform;
  cssW: number;
  cssH: number;
  sourceScale: number;
  displayPct: number;
  isFit: boolean;
  setView: (v: ViewTransform) => void;
  /** This and the ones below zoom about the middle of the view. */
  setPercent: (pct: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  fit: () => void;
  actualSize: () => void;
  /**
   * Cursor-anchored zoom step from a wheel/pinch delta. The DOM wheel
   * listener itself lives in useViewportGestures — this hook keeps the
   * zoom math and fit machinery only.
   */
  wheelZoom: (e: { deltaY: number; clientX: number; clientY: number }) => void;
}

export function useCanvasZoom(args: {
  /** The pane that scrolls. */
  scrollRef: RefObject<HTMLElement>;
  /** The figure in it, `cssW` × `cssH` large. */
  figureRef: RefObject<HTMLElement>;
  sourceScale: number;
  modelW: number;
  modelH: number;
}): CanvasZoom {
  const { scrollRef, figureRef, sourceScale, modelW, modelH } = args;
  const [view, showView] = useState<ViewTransform>({ zoom: 1, mode: "fit" });

  // Latest values for callbacks invoked from imperative listeners.
  const s = useRef({ sourceScale, modelW, modelH });
  s.current = { sourceScale, modelW, modelH };
  // Not the view last drawn: several notches of a wheel can come before a
  // render.
  const latest = useRef(view);
  /** The spot that the next render keeps where it is. */
  const anchor = useRef<Anchor | null>(null);
  /** The last one, and where the figure was once it was kept. */
  const kept = useRef<{ anchor: Anchor; figure: DOMRect } | null>(null);

  const change = useCallback(
    (next: ViewTransform, at: ScreenPoint | null): void => {
      const figure = figureRef.current?.getBoundingClientRect();
      const isZoom = next.zoom !== latest.current.zoom;
      anchor.current =
        at !== null && isZoom && figure !== undefined && figure.width > 0
          ? anchorAt(at, figure, kept.current)
          : null;
      latest.current = next;
      showView(next);
    },
    [figureRef],
  );
  const setView = useCallback(
    (next: ViewTransform): void => change(next, null),
    [change],
  );
  const middleOfView = useCallback((): ScreenPoint | null => {
    const pane = scrollRef.current;
    if (pane === null) return null;
    const { left, top } = pane.getBoundingClientRect();
    return {
      x: left + pane.clientLeft + pane.clientWidth / 2,
      y: top + pane.clientTop + pane.clientHeight / 2,
      isMiddle: true,
    };
  }, [scrollRef]);

  // The raw (uncapped) zoom at which the whole figure fits the pane. Used as
  // the zoom-out FLOOR: for a high-res image the display-% floor sits above
  // this, so without it zoom-out stops before the figure is fully visible.
  // Kept fresh by the fit effect's ResizeObserver below and read by the
  // zoom callbacks.
  const fitFloorRef = useRef<number>(Infinity);
  const recomputeFitFloor = useCallback((): number => {
    const el = scrollRef.current;
    if (el === null) return Infinity;
    const f = fitZoom(...contentSize(el), s.current.modelW, s.current.modelH);
    fitFloorRef.current = f;
    return f;
  }, [scrollRef]);

  // Fit mode: re-derive zoom to fit the container. Runs on mount, on resize,
  // and whenever the model dims or sourceScale change while in fit mode
  // (sourceScale is the fit ceiling, so a new large image must re-fit).
  useEffect(() => {
    const el = scrollRef.current;
    if (el === null) return;
    function applyFit(): void {
      // A background tab is display:none and measures 0×0 (design D15). Skip
      // it so the tab keeps its zoom and re-fits when it is shown again.
      if (el!.clientWidth === 0 && el!.clientHeight === 0) return;
      // Keep the zoom-out floor current on every resize, even when we're not
      // in fit mode (the user may be zoomed in and about to zoom back out).
      recomputeFitFloor();
      if (latest.current.mode !== "fit") return;
      const z = fitZoom(
        ...contentSize(el!),
        s.current.modelW,
        s.current.modelH,
        s.current.sourceScale,
      );
      if (z !== latest.current.zoom) setView({ zoom: z, mode: "fit" });
    }
    applyFit();
    const ro = new ResizeObserver(applyFit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [
    scrollRef,
    modelW,
    modelH,
    sourceScale,
    view.mode,
    recomputeFitFloor,
    setView,
  ]);

  // Cursor-anchored wheel zoom. Called by useViewportGestures (the single
  // wheel owner) when the resolver says "zoom-view" — this hook registers
  // no DOM listeners of its own.
  const wheelZoom = useCallback(
    (e: { deltaY: number; clientX: number; clientY: number }): void => {
      const zoom = clampViewZoom(
        latest.current.zoom * Math.exp(-e.deltaY * 0.0015),
        s.current.sourceScale,
        fitFloorRef.current,
      );
      change({ zoom, mode: "free" }, { x: e.clientX, y: e.clientY });
    },
    [change],
  );

  const { cssW, cssH, displayPct } = deriveCss(
    view,
    sourceScale,
    modelW,
    modelH,
  );

  // Only now has the figure its new size. Before, the browser would keep the
  // scroll position within the old one, which is none at all in Fit.
  useLayoutEffect(() => {
    const pane = scrollRef.current;
    const figure = figureRef.current?.getBoundingClientRect();
    const spot = anchor.current;
    anchor.current = null;
    if (pane === null || figure === undefined || spot === null) return;
    const { x, y } = (spot.isMiddle ? middleOfView() : null) ?? spot;
    pane.scrollLeft += figure.left + spot.u * figure.width - x;
    pane.scrollTop += figure.top + spot.v * figure.height - y;
    kept.current = {
      anchor: { ...spot, x, y },
      figure: figureRef.current!.getBoundingClientRect(),
    };
  }, [scrollRef, figureRef, middleOfView, cssW, cssH]);

  const zoomIn = useCallback(
    () =>
      change(
        nextViewForZoomIn(
          latest.current,
          s.current.sourceScale,
          recomputeFitFloor(),
        ),
        middleOfView(),
      ),
    [change, middleOfView, recomputeFitFloor],
  );
  const zoomOut = useCallback(
    () =>
      change(
        nextViewForZoomOut(
          latest.current,
          s.current.sourceScale,
          recomputeFitFloor(),
        ),
        middleOfView(),
      ),
    [change, middleOfView, recomputeFitFloor],
  );
  const actualSize = useCallback(
    () => change(nextViewForActualSize(s.current.sourceScale), middleOfView()),
    [change, middleOfView],
  );
  const fit = useCallback(
    () => setView({ zoom: latest.current.zoom, mode: "fit" }),
    [setView],
  );
  const setPercent = useCallback(
    (pct: number) =>
      change(
        nextViewForPercent(pct, s.current.sourceScale, recomputeFitFloor()),
        middleOfView(),
      ),
    [change, middleOfView, recomputeFitFloor],
  );

  return {
    view,
    cssW,
    cssH,
    sourceScale,
    displayPct,
    isFit: view.mode === "fit",
    setView,
    setPercent,
    zoomIn,
    zoomOut,
    fit,
    actualSize,
    wheelZoom,
  };
}
