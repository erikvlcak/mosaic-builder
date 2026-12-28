import type { FigureState } from "./model/figure-state";
import {
  newFigureSettingsOf,
  type NewFigureSettings,
} from "./model/new-figure-settings";
import { validateFigureSettings } from "./model/schema";
import { readStored, writeStored } from "./stored-json";

const STORAGE_KEY = "mosaic-new-figures";

/** Null when nothing is stored that a project file could hold as well. */
export function readNewFigureSettings(): NewFigureSettings | null {
  const stored = validateFigureSettings(readStored(STORAGE_KEY), STORAGE_KEY);
  return stored.ok ? newFigureSettingsOf(stored.value) : null;
}

/** False when the computer doesn't store them. */
export function saveNewFigureSettings(state: FigureState): boolean {
  return writeStored(STORAGE_KEY, newFigureSettingsOf(state));
}
