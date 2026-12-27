import { useCallback, useMemo, useRef } from "react";
import type {
  MosaicApi,
  OpenedImageDto,
  ReadPathsResult,
} from "../../preload/api";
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
import { messageOf } from "../model/message-of";
import { firstEmptyPanel, isEmptyPanel, panelsToFill } from "../model/panels";
import { fileKey } from "../model/paths";
import type { TypedScales } from "../model/typed-scales";
import { waitingImages } from "../model/used-files";
import type { Toast } from "./useToasts";

export interface FilePlacementDeps {
  api: Pick<MosaicApi, "readPaths" | "pathOfFile">;
  /** The state of that very moment, which the last render can be behind. */
  current: () => FigureState;
  /** Leaves alone what is being edited when the files have been read. */
  insert: (action: FigureAction) => void;
  /** From its return on, `dispatch` leaves the files in the folder to the tree. */
  openFolder: (folder: string) => void;
  /** Highlights the file where the left panel lists it. */
  reveal: (path: string) => void;
  /** Tells the tree of files that were just read. */
  noteFound: (paths: readonly string[]) => void;
  /** Tells the images that are there what their files hold now. */
  noteRead: (files: readonly OpenedImageDto[]) => void;
  typedScales: () => TypedScales;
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
  /** For files picked for an empty panel. Waits for the placements before it. */
  placePicked: (
    this: void,
    files: readonly OpenedImageDto[],
    panelId: string,
  ) => Promise<void>;
  /**
   * For what is dropped from another app (file tree, design D17). Folders open
   * in the tree; without a panel, images only join the project. Call it during
   * the drop.
   */
  drop: (
    this: void,
    files: readonly File[],
    panelId: string | null,
  ) => Promise<void>;
  /**
   * For files that come in without a panel. One whose folder is open is in the
   * tree already, and stays out of the project (file tree, design D16).
   */
  addOpened: (this: void, files: readonly OpenedImageDto[]) => void;
}

export function useFilePlacement({
  api,
  current,
  insert,
  openFolder,
  reveal,
  noteFound,
  noteRead,
  typedScales,
  pushToast,
}: FilePlacementDeps): FilePlacement {
  /** Gives what to say about those that don't fit. */
  const placeOpened = useCallback(
    (files: readonly OpenedImageDto[], panelId: string | null): string[] => {
      noteRead(files);
      // Not the state last drawn: two placements can come between two renders.
      const state = current();
      // The panel can go away while the files are read.
      const target = state.panels.find((p) => p.id === panelId);
      const start = (target ?? firstEmptyPanel(state.panels))?.id;
      const room =
        start === undefined ? 0 : panelsToFill(state.panels, start).length;
      if (start !== undefined) {
        noteFound(files.map((file) => file.filePath));
        insert(placeImages(itemsToPlace(files, state, typedScales()), start));
      }
      const left = files.slice(room);
      return left.length > 0 ? [noRoomFor(left, current())] : [];
    },
    [current, insert, noteFound, noteRead, typedScales],
  );

  const lastPlaced = useRef<Promise<void>>(Promise.resolve());
  const inTurn = useCallback((takeIn: () => Promise<void> | void) => {
    const before = lastPlaced.current;
    async function takeInTurn(): Promise<void> {
      // A file that is quicker to read must not overtake an earlier one.
      await before;
      await takeIn();
    }
    lastPlaced.current = takeInTurn();
    return lastPlaced.current;
  }, []);

  /** `takeIn` gets what lies at the paths, and gives what there is to say. */
  const readInTurn = useCallback(
    (
      paths: readonly string[],
      takeIn: (read: ReadPathsResult) => string[],
      refused: readonly string[] = [],
    ): Promise<void> => {
      const reading = api.readPaths([...paths]).catch((err: unknown) => {
        pushToast({ kind: "error", message: messageOf(err) });
        return null;
      });
      return inTurn(async () => {
        const read = await reading;
        if (read === null) return;
        const all = { ...read, refused: [...refused, ...read.refused] };
        const notices = importNotices(all, takeIn(read));
        for (const notice of notices) pushToast(notice);
      });
    },
    [api, inTurn, pushToast],
  );

  const place = useCallback(
    (paths: readonly string[], panelId: string | null): Promise<void> =>
      readInTurn(paths, (read) => placeOpened(read.files, panelId)),
    [readInTurn, placeOpened],
  );

  const placePicked = useCallback(
    (files: readonly OpenedImageDto[], panelId: string): Promise<void> =>
      inTurn(() => {
        // The panel can be filled, hidden or gone since it was clicked. It was
        // picked for being empty, so nothing in it may be replaced.
        const panel = current().panels.find((p) => p.id === panelId);
        const isEmpty = panel !== undefined && isEmptyPanel(panel);
        const messages = placeOpened(files, isEmpty ? panelId : null);
        for (const message of messages) pushToast({ kind: "info", message });
      }),
    [inTurn, current, placeOpened, pushToast],
  );

  const addOpened = useCallback(
    (files: readonly OpenedImageDto[]): void => {
      const [first] = files;
      if (first === undefined) return;
      noteRead(files);
      const { pool } = current();
      const listed = new Set(pool.map(keyOf));
      const added = files.filter((file) => !listed.has(keyOf(file)));
      insert(importImages(poolItemsFrom(added, typedScales())));
      reveal(first.filePath);
    },
    [current, insert, reveal, noteRead, typedScales],
  );

  const drop = useCallback(
    (files: readonly File[], panelId: string | null): Promise<void> => {
      const paths = files.map((file) => api.pathOfFile(file));
      // Such as a picture out of a browser or a mail.
      const notOnDisk = files
        .filter((_, i) => paths[i] === "")
        .map(
          ({ name }) =>
            `${name} could not be opened: it has to be saved on this computer first.`,
        );
      function takeIn(read: ReadPathsResult): string[] {
        for (const folder of read.folders) openFolder(folder);
        // The panel can go away while the files are read.
        const isThere = current().panels.some((p) => p.id === panelId);
        if (isThere) return placeOpened(read.files, panelId);
        addOpened(read.files);
        return [];
      }
      return readInTurn(
        paths.filter((path) => path !== ""),
        takeIn,
        notOnDisk,
      );
    },
    [api, current, readInTurn, openFolder, placeOpened, addOpened],
  );

  return useMemo(
    () => ({ place, placePicked, drop, addOpened }),
    [place, placePicked, drop, addOpened],
  );
}

function keyOf(file: Pick<OpenedImageDto, "filePath" | "realPath">): string {
  return fileKey(file.filePath, file.realPath);
}

/**
 * Those that joined the project all the same are in "Other images". Any others
 * stay where they came from, which is then the one thing true of all.
 */
function noRoomFor(
  files: readonly OpenedImageDto[],
  state: Pick<FigureState, "pool" | "panels">,
): string {
  const waiting = new Set(waitingImages(state).map(keyOf));
  const areListed = files.every((file) => waiting.has(keyOf(file)));
  const one = files.length === 1;
  const images = one ? "1 image" : `${files.length} images`;
  const where = areListed
    ? `${one ? "is" : "are"} in Other images`
    : `${one ? "was" : "were"} not placed`;
  return `Not enough empty panels: ${images} ${where}.`;
}
