// View-transform math for the editor canvas. This is a VIEW concern only:
// it never touches FigureState or the model figure-px space. `zoom` is the
// model→CSS multiple; `sourceScale` is editorBackingDims/model, i.e. the
// export scale, so display-100% (1 source-px = 1 screen-px) is zoom ===
// sourceScale. Bounds are expressed in display-% terms, hence they scale by
// sourceScale.

export const ZOOM_MIN = 0.1; // 10% of source-100%
export const ZOOM_MAX = 8; // 800% of source-100%

export function clampViewZoom(
  zoom: number,
  sourceScale: number,
  fitZoomFloor = Infinity,
): number {
  // The display-% floor scales with sourceScale, so a high-res image raises
  // it to a zoom where the figure is still bigger than the pane — you hit the
  // floor before the whole figure fits and "can't zoom out enough". Lower the
  // floor to the fit zoom whenever that's smaller, so zoom-out can always
  // reach a fully-visible figure. Guard fitZoomFloor > 0 (a zero/degenerate
  // container must not collapse the floor to 0).
  const displayFloor = ZOOM_MIN * sourceScale;
  const lo =
    fitZoomFloor > 0 ? Math.min(displayFloor, fitZoomFloor) : displayFloor;
  const hi = ZOOM_MAX * sourceScale;
  return Math.max(lo, Math.min(hi, zoom));
}

export function fitZoom(
  containerW: number,
  containerH: number,
  modelW: number,
  modelH: number,
  maxZoom = Infinity,
): number {
  // Guard against a zero/negative container (pre-layout, hidden tab): fall
  // back to 1 so the canvas is never sized to 0.
  if (containerW <= 0 || containerH <= 0) return 1;
  // "Fit" shrinks to fit but must not magnify past maxZoom — for an empty or
  // small figure in a large pane, blowing a blank 800×600 canvas up to fill
  // the viewport reads as "the canvas is huge and I can't zoom out". Callers
  // pass sourceScale (display-100%) as the ceiling.
  return Math.min(containerW / modelW, containerH / modelH, maxZoom);
}

export function zoomToCssSize(
  zoom: number,
  modelW: number,
  modelH: number,
): { cssW: number; cssH: number } {
  return { cssW: modelW * zoom, cssH: modelH * zoom };
}
