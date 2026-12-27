import { readFileSync, writeFileSync } from "node:fs";
import type { Rectangle } from "electron";

/** Where the window was last. The bounds are those it has unmaximized. */
export interface WindowPlace extends Rectangle {
  isMaximized: boolean;
}

/** Without `x` and `y`, the system puts the window into the middle. */
export type WindowBounds = Pick<Rectangle, "width" | "height"> &
  Partial<Pick<Rectangle, "x" | "y">>;

/** Of the title bar, in px: what has to be on a screen to drag it by. */
const GRIP = { width: 100, height: 20 };

export function readPlace(file: string): WindowPlace | null {
  let stored: unknown;
  try {
    stored = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  if (typeof stored !== "object" || stored === null) return null;
  const { x, y, width, height, isMaximized } = stored as Partial<
    Record<keyof WindowPlace, unknown>
  >;
  if (!isWhole(x) || !isWhole(y) || !isWhole(width) || !isWhole(height)) {
    return null;
  }
  if (width <= 0 || height <= 0) return null;
  return { x, y, width, height, isMaximized: isMaximized === true };
}

function isWhole(n: unknown): n is number {
  return Number.isInteger(n);
}

export function savePlace(file: string, place: WindowPlace): void {
  try {
    writeFileSync(file, JSON.stringify(place));
  } catch (err) {
    console.warn("The place of the window could not be saved:", err);
  }
}

/**
 * The screens can be others than last time. `areas` are the parts of them that
 * a window can have, the main screen's first.
 */
export function withinScreens(
  { x, y, width, height }: Rectangle,
  areas: readonly Rectangle[],
): WindowBounds {
  const home = areas.find(
    (area) =>
      Math.min(x + width, area.x + area.width) - Math.max(x, area.x) >=
        GRIP.width &&
      y >= area.y &&
      y + GRIP.height <= area.y + area.height,
  );
  const area = home ?? areas[0];
  const size = {
    width: Math.min(width, area?.width ?? width),
    height: Math.min(height, area?.height ?? height),
  };
  return home === undefined ? size : { x, y, ...size };
}
