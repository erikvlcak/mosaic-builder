import { useCallback, useMemo, useRef } from "react";
import type { MosaicApi, OpenedImageDto } from "../../preload/api";
import {
  importNotices,
  itemsToPlace,
  poolItemsFrom,
} from "../image/picked-files";
import {
  importImages,
  placeImages,
  type FigureAction,
} from "../model/figure-actions";
import type { FigureState } from "../model/figure-state";
import { firstEmptyPanel, panelsToFill } from "../model/panels";
import { pathKey } from "../model/paths";
import type { Toast } from "./useToasts";

export interface FilePlacementDeps {
  api: Pick<MosaicApi, "readPaths">;
  /** Ends what is being edited, and gives the state of that very moment. */
  commit: () => FigureState;
  dispatch: (action: FigureAction) => void;
  /** Highlights the file where the left panel lists it. */
  reveal: (path: string) => void;
  pushToast: (t: Omit<Toast, "id">) => void;
}

/**
 * Puts files into panels: the first replaces what the panel shows, the others
 * fill the empty ones after it (file tree, design D15). Without a panel they
 * start at the first empty one.
 */
export interface FilePlacement {
  place: (
    this: void,
    paths: readonly string[],
    panelId: string | null,
  ) => Promise<void>;
  /** The same for files whose header was read already. */
  placeOpened: (
    this: void,
    files: readonly OpenedImageDto[],
    panelId: string | null,
  ) => void;
  /**
   * For files that come in without a panel. One whose folder is open is in the
   * tree already, and stays out of the project (file tree, design D16).
   */
  addOpened: (this: void, files: readonly OpenedImageDto[]) => void;
}

export function useFilePlacement({
  api,
  commit,
  dispatch,
  reveal,
  pushToast,
}: FilePlacementDeps): FilePlacement {
  const placeOpened = useCallback(
    (files: readonly OpenedImageDto[], panelId: string | null): void => {
      // Not the state last drawn: two placements can come between two renders.
      const state = commit();
      // The panel can go away while the files are read.
      const target = state.panels.find((p) => p.id === panelId);
      const start = (target ?? firstEmptyPanel(state.panels))?.id;
      const room =
        start === undefined ? 0 : panelsToFill(state.panels, start).length;
      if (start !== undefined) {
        dispatch(placeImages(itemsToPlace(files, state), start));
      }
      const left = files.length - room;
      if (left > 0) pushToast({ kind: "info", message: notPlaced(left) });
    },
    [commit, dispatch, pushToast],
  );

  const lastPlaced = useRef<Promise<void>>(Promise.resolve());
  const place = useCallback(
    (paths: readonly string[], panelId: string | null): Promise<void> => {
      const reading = api.readPaths([...paths]).catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        pushToast({ kind: "error", message });
        return null;
      });
      const before = lastPlaced.current;
      async function placeInTurn(): Promise<void> {
        // A file that is quicker to read must not overtake an earlier one.
        await before;
        const read = await reading;
        if (read === null) return;
        placeOpened(read.files, panelId);
        for (const notice of importNotices(read)) pushToast(notice);
      }
      lastPlaced.current = placeInTurn();
      return lastPlaced.current;
    },
    [api, placeOpened, pushToast],
  );

  const addOpened = useCallback(
    (files: readonly OpenedImageDto[]): void => {
      const [first] = files;
      if (first === undefined) return;
      const { pool } = commit();
      const listed = new Set(pool.map((item) => pathKey(item.filePath)));
      const added = files.filter((file) => !listed.has(pathKey(file.filePath)));
      dispatch(importImages(poolItemsFrom(added, pool)));
      reveal(first.filePath);
    },
    [commit, dispatch, reveal],
  );

  return useMemo(
    () => ({ place, placeOpened, addOpened }),
    [place, placeOpened, addOpened],
  );
}

function notPlaced(count: number): string {
  const images = count === 1 ? "1 image was" : `${count} images were`;
  return `Not enough empty panels: ${images} not placed.`;
}
