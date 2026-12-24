const MARGIN_PX = 8;

/**
 * Where a menu opened at a point goes (right-click menu, design D1): down and
 * right of it, moved left and up as far as the window needs. The app has no
 * minimum window size, so a menu taller than the window gets a height to
 * scroll in.
 */
export function placeMenu({
  x,
  y,
  width,
  height,
  windowWidth,
  windowHeight,
}: {
  x: number;
  y: number;
  width: number;
  height: number;
  windowWidth: number;
  windowHeight: number;
}): { left: number; top: number; maxHeight: number } {
  return {
    left: fit(x, width, windowWidth),
    top: fit(y, height, windowHeight),
    maxHeight: Math.max(0, windowHeight - 2 * MARGIN_PX),
  };
}

function fit(at: number, size: number, windowSize: number): number {
  return Math.max(MARGIN_PX, Math.min(at, windowSize - MARGIN_PX - size));
}
