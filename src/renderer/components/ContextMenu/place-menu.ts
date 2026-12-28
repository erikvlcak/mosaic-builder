const MARGIN_PX = 8;
/** Farther away from the point, a menu would look like that of something else. */
const REACH_PX = 480;

/** In window coordinates. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Args {
  x: number;
  y: number;
  width: number;
  height: number;
  windowWidth: number;
  windowHeight: number;
  /** What the menu edits, and should leave in sight. */
  beside?: Box | undefined;
}

/**
 * Where a menu opened at a point goes (right-click menu, design D1): down and
 * right of it, moved left and up as far as the window needs. The app has no
 * minimum window size, so a menu taller than the window gets a height to
 * scroll in.
 */
export function placeMenu(args: Args): {
  left: number;
  top: number;
  maxHeight: number;
} {
  const { width, height, windowWidth, windowHeight } = args;
  const { x, y } = pointBeside(args);
  return {
    left: fit(x, width, windowWidth),
    top: fit(y, height, windowHeight),
    maxHeight: Math.max(0, windowHeight - 2 * MARGIN_PX),
  };
}

/**
 * The point moved off the object, to the first side that is near and has room
 * for the menu. What is edited can be several labels all over the figure.
 */
function pointBeside({
  x,
  y,
  width,
  height,
  windowWidth,
  windowHeight,
  beside,
}: Args): { x: number; y: number } {
  if (beside === undefined) return { x, y };
  // An object that is scrolled away can lie wholly to one side of the point.
  const right = Math.max(x, beside.right + MARGIN_PX);
  if (right - x <= REACH_PX && right + width <= windowWidth - MARGIN_PX) {
    return { x: right, y };
  }
  const left = Math.min(x, beside.left - MARGIN_PX) - width;
  if (x - (left + width) <= REACH_PX && left >= MARGIN_PX) {
    return { x: left, y };
  }
  const below = Math.max(y, beside.bottom + MARGIN_PX);
  if (below - y <= REACH_PX && below + height <= windowHeight - MARGIN_PX) {
    return { x, y: below };
  }
  const above = Math.min(y, beside.top - MARGIN_PX) - height;
  if (y - (above + height) <= REACH_PX && above >= MARGIN_PX) {
    return { x, y: above };
  }
  return { x, y };
}

function fit(at: number, size: number, windowSize: number): number {
  return Math.max(MARGIN_PX, Math.min(at, windowSize - MARGIN_PX - size));
}
