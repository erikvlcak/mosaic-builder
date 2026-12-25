import { useCallback, useState } from "react";
import { readStored, writeStored } from "../stored-json";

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
    writeStored(STORAGE_KEY, next);
  }, []);
  return { width, setWidth };
}

function readStoredWidth(): number {
  const stored = readStored(STORAGE_KEY);
  const isValid =
    typeof stored === "number" &&
    stored >= MIN_PANEL_WIDTH &&
    stored <= MAX_PANEL_WIDTH;
  return isValid ? stored : DEFAULT_WIDTH;
}
