import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PreviewSource, PreviewStore } from "../image/preview-store";
import {
  NO_FILES_SELECTED,
  selectedIn,
  selectFile,
  type FileSelection,
} from "../model/file-selection";
import { pathKey, samePath } from "../model/paths";
import type { ListedFile } from "../model/used-files";
import type { FilePlacement } from "./useFilePlacement";

/** What a file's row calls. The same object for good: the rows are memoized. */
export interface FileActions {
  /** `clicks` is a click's `detail`: 2 for the second of a double-click. */
  select: (
    path: string,
    keys: { range: boolean; toggle: boolean },
    clicks?: number,
  ) => void;
  /** Into the first empty panel, with the others when it is selected. */
  place: (path: string) => void;
  /** The same for a double-click, whose own clicks have changed the selection. */
  placeDoubleClicked: (path: string) => void;
  /** False for a file that can't be read. */
  canPlace: (path: string) => boolean;
  /**
   * What a menu on the file is about: the selection when the file is in it, else
   * this file alone, also when it can't be read or is gone.
   */
  filesOfMenu: (path: string) => readonly ListedFile[];
  /** Gives the files that are dragged, which are selected from then on. */
  startDrag: (path: string) => readonly string[];
  endDrag: () => void;
}

/** What a list of files in the left panel needs so that they can be placed. */
export interface PlaceableFiles {
  /** By `pathKey`. */
  selected: ReadonlySet<string>;
  actions: FileActions;
}

interface PlaceableFilesDeps {
  /** Those of the left panel, from the top. */
  files: readonly (PreviewSource & ListedFile)[];
  previews: PreviewStore;
  place: FilePlacement["place"];
  /** A drag ended, wherever. */
  onDragEnd: () => void;
  isActive: boolean;
}

/** The files that are selected and dragged in the left panel. */
export function usePlaceableFiles(deps: PlaceableFilesDeps): {
  placeable: PlaceableFiles;
  /** The first of the files that are dragged now. */
  dragged: PreviewSource | null;
  hasSelection: () => boolean;
  clearSelection: () => void;
  /** From this panel on. False when no file is selected. */
  placeSelected: (panelId: string) => boolean;
} {
  const { isActive } = deps;
  const latest = useRef(deps);
  latest.current = deps;
  const [selection, setSelection] = useState(NO_FILES_SELECTED);
  const selectionRef = useRef(selection);
  const beforeDoubleClick = useRef(NO_FILES_SELECTED);
  const [dragged, setDragged] = useState<PreviewSource | null>(null);

  const change = useCallback((next: FileSelection): void => {
    selectionRef.current = next;
    setSelection(next);
  }, []);
  const clearSelection = useCallback(
    (): void => change(NO_FILES_SELECTED),
    [change],
  );
  const hasSelection = useCallback(
    // Also one whose folder is collapsed: it shows again with the folder.
    (): boolean => selectionRef.current.paths.length > 0,
    [],
  );
  const placeSelected = useCallback(
    (panelId: string): boolean => {
      const paths = selectedIn(usable(latest.current), selectionRef.current);
      if (paths.length === 0) return false;
      clearSelection();
      void latest.current.place(paths, panelId);
      return true;
    },
    [clearSelection],
  );

  const actions = useMemo<FileActions>(() => {
    /** The selection when `path` is in it, else this file alone. */
    function withSelected(path: string): string[] {
      const isPath = (other: string): boolean => samePath(other, path);
      const order = usable(latest.current);
      const selected = selectedIn(order, selectionRef.current);
      return selected.some(isPath) ? selected : order.filter(isPath);
    }
    function place(path: string): void {
      const paths = withSelected(path);
      if (paths.length === 0) return;
      clearSelection();
      void latest.current.place(paths, null);
    }
    return {
      select: (path, keys, clicks = 0) => {
        const before = selectionRef.current;
        const next = selectFile(usable(latest.current), before, path, keys);
        if (keys.range || keys.toggle) beforeDoubleClick.current = next;
        else if (clicks < 2) beforeDoubleClick.current = before;
        change(next);
      },
      placeDoubleClicked: (path) => {
        change(beforeDoubleClick.current);
        beforeDoubleClick.current = NO_FILES_SELECTED;
        place(path);
      },
      place,
      canPlace: (path) => withSelected(path).length > 0,
      filesOfMenu: (path) => {
        const { files } = latest.current;
        const paths = withSelected(path);
        const chosen = paths.length > 0 ? paths : [path];
        return chosen.map(
          (p) => files.find((file) => samePath(file.path, p)) ?? { path: p },
        );
      },
      startDrag: (path) => {
        const paths = withSelected(path);
        change({ paths, anchor: path });
        const { files } = latest.current;
        const [first] = paths.map(pathKey);
        setDragged(files.find((file) => pathKey(file.path) === first) ?? null);
        return paths;
      },
      endDrag: () => {
        setDragged(null);
        latest.current.onDragEnd();
      },
    };
  }, [change, clearSelection]);

  // A row that goes away during the drag, with its file, gets no `dragend`.
  // The pointer is silent until the drag is over.
  useEffect(() => {
    if (dragged === null || !isActive) return;
    window.addEventListener("pointermove", actions.endDrag);
    return () => window.removeEventListener("pointermove", actions.endDrag);
  }, [dragged, isActive, actions]);

  const placeable = useMemo(
    () => ({ selected: new Set(selection.paths.map(pathKey)), actions }),
    [selection, actions],
  );
  return { placeable, dragged, hasSelection, clearSelection, placeSelected };
}

/** Without the files that can't be read (file tree, design D5). */
function usable({ files, previews }: PlaceableFilesDeps): string[] {
  return files
    .filter((file) => previews.get(file, "small").status !== "failed")
    .map((file) => file.path);
}
