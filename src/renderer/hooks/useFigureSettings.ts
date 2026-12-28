import { useCallback, useMemo, useRef, useState } from "react";
import { readStored, writeStored } from "../stored-json";

const STORAGE_KEY = "mosaic-figure-settings";

const SECTION_IDS = [
  "letters",
  "text",
  "symbols",
  "scalebars",
  "gutter",
] as const;

export type SettingsSectionId = (typeof SECTION_IDS)[number];

export interface FigureSettingsView {
  isOpen: boolean;
  unfolded: ReadonlySet<SettingsSectionId>;
  /** Set until the panel of the tab in front has scrolled to it. */
  toShow: SettingsSectionId | null;
  setOpen: (this: void, open: boolean) => void;
  toggle: (this: void, id: SettingsSectionId) => void;
  /** Opens the panel with this section unfolded and in view. */
  show: (this: void, id: SettingsSectionId) => void;
  onShown: (this: void) => void;
}

interface Stored {
  isOpen: boolean;
  unfolded: readonly SettingsSectionId[];
}

const AT_FIRST: Stored = { isOpen: false, unfolded: ["letters"] };

/**
 * How the user left the Figure settings panel, in all tabs and for the next
 * start of the app (one place for settings, design D7). Never undone.
 */
export function useFigureSettings(): FigureSettingsView {
  const [stored, setStored] = useState(readStoredView);
  const [toShow, setToShow] = useState<SettingsSectionId | null>(null);
  const latest = useRef(stored);

  const change = useCallback((to: Partial<Stored>): void => {
    latest.current = { ...latest.current, ...to };
    setStored(latest.current);
    writeStored(STORAGE_KEY, latest.current);
  }, []);

  return useMemo(() => {
    const without = (id: SettingsSectionId): SettingsSectionId[] =>
      latest.current.unfolded.filter((other) => other !== id);
    return {
      isOpen: stored.isOpen,
      unfolded: new Set(stored.unfolded),
      toShow,
      setOpen: (isOpen) => change({ isOpen }),
      toggle: (id) => {
        const others = without(id);
        const isUnfolded = others.length < latest.current.unfolded.length;
        change({ unfolded: isUnfolded ? others : [...others, id] });
      },
      show: (id) => {
        change({ isOpen: true, unfolded: [...without(id), id] });
        setToShow(id);
      },
      onShown: () => setToShow(null),
    };
  }, [stored, toShow, change]);
}

function readStoredView(): Stored {
  const stored = readStored(STORAGE_KEY);
  if (typeof stored !== "object" || stored === null) return AT_FIRST;
  const { isOpen, unfolded } = stored as Record<string, unknown>;
  const isValid =
    typeof isOpen === "boolean" &&
    Array.isArray(unfolded) &&
    unfolded.every((id) => (SECTION_IDS as readonly unknown[]).includes(id));
  return isValid
    ? { isOpen, unfolded: unfolded as SettingsSectionId[] }
    : AT_FIRST;
}
