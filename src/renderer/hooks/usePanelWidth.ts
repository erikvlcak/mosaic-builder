import { useCallback, useState } from "react";

const STORAGE_KEY = "mosaic-panel-width";
const DEFAULT_WIDTH = 232;

export const MIN_PANEL_WIDTH = 200;
export const MAX_PANEL_WIDTH = 480;

/**
 * The width of the left panel in all tabs, kept for the next start of the app
 * (file tree, design D8).
 */
export function usePanelWidth(): {
  width: number;
  setWidth: (width: number) => void;
} {
  const [width, setWidthState] = useState(readStoredWidth);
  const setWidth = useCallback((next: number): void => {
    setWidthState(next);
    try {
      localStorage.setItem(STORAGE_KEY, String(next));
    } catch {
      // Best effort, as for the theme: the panel still gets its width.
    }
  }, []);
  return { width, setWidth };
}

function readStoredWidth(): number {
  try {
    const stored = Number(localStorage.getItem(STORAGE_KEY));
    const isValid = stored >= MIN_PANEL_WIDTH && stored <= MAX_PANEL_WIDTH;
    return isValid ? stored : DEFAULT_WIDTH;
  } catch {
    return DEFAULT_WIDTH;
  }
}
