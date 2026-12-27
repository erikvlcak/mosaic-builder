import { useCallback, useMemo, useRef, useState } from "react";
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
import {
  findPanelAt,
  firstEmptyPanel,
  isEmptyPanel,
  panelsToFill,
  type Panel,
} from "../model/panels";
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
  /** Shows the files where the left panel lists them. */
  reveal: (paths: readonly string[]) => void;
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
  /**
   * Files are still being read for this figure. It counts as work: a project
   * that is opened meanwhile must not take the figure's place.
   */
  isPlacing: boolean;
  /** Before another figure takes the place of this one. */
  forgetWaiting: (this: void) => void;
}

/** Why files can't go where they were meant to. */
type Refusal = "The panel is gone" | "The panel is hidden now";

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
  /** The panel that each image was last placed in from here, by its id. */
  const placedIn = useRef(new Map<string, string>());
  /** Gives what to say about those that don't fit. */
  const placeOpened = useCallback(
    (files: readonly OpenedImageDto[], start: Panel | undefined): string[] => {
      noteRead(files);
      // Not the state last drawn: two placements can come between two renders.
      const state = current();
      const targets =
        start === undefined ? [] : panelsToFill(state.panels, start.id);
      if (start !== undefined) {
        noteFound(files.map((file) => file.filePath));
        const items = itemsToPlace(files, state, typedScales());
        insert(placeImages(items, start.id));
        for (const panel of current().panels) {
          if (panel.imageId === undefined || !targets.includes(panel.id)) {
            continue;
          }
          placedIn.current.set(panel.imageId, panel.id);
        }
      }
      const left = files.slice(targets.length);
      if (left.length === 0) return [];
      return [notPlaced(noRoomIn(current()), left, current())];
    },
    [current, insert, noteFound, noteRead, typedScales],
  );

  /**
   * The panel that takes files which were dropped on `meant`, as that panel was
   * then. The figure can have changed while they were read, and what the user
   * did last wins. Undefined when there is no room.
   */
  const panelFor = useCallback(
    (meant: Panel): Panel | Refusal | undefined => {
      const { panels } = current();
      const same = panels.find((p) => p.id === meant.id);
      // Merged panels have a new id.
      const now = same ?? findPanelAt(panels, meant.row, meant.col);
      if (now === null) return "The panel is gone";
      if (now.hidden === true && meant.hidden !== true) {
        return "The panel is hidden now";
      }
      const { imageId } = now;
      const isMeantToReplace =
        imageId === undefined ||
        imageId === meant.imageId ||
        (same !== undefined && meant.imageId !== undefined) ||
        // A later drop on the same panel wins.
        placedIn.current.get(imageId) === now.id;
      if (isMeantToReplace) return now;
      const next = panelsToFill(panels, now.id)[1];
      return panels.find((p) => p.id === next);
    },
    [current],
  );
  const panelOf = useCallback(
    (panelId: string | null): Panel | undefined =>
      current().panels.find((p) => p.id === panelId),
    [current],
  );

  const [waiting, setWaiting] = useState(0);
  /** Up to `forgotten`, they are for a figure that is gone. */
  const turns = useRef({ last: 0, forgotten: 0, done: 0 });
  const lastPlaced = useRef<Promise<void>>(Promise.resolve());
  /**
   * `read` can take long, so whether its figure is still there is asked after
   * it.
   */
  const inTurn = useCallback(<T>(read: Promise<T>, takeIn: (r: T) => void) => {
    const before = lastPlaced.current;
    const turn = ++turns.current.last;
    setWaiting((n) => n + 1);
    async function takeInTurn(): Promise<void> {
      // A file that is quicker to read must not overtake an earlier one.
      await before;
      try {
        const result = await read;
        if (turn > turns.current.forgotten) takeIn(result);
      } finally {
        turns.current.done = turn;
        setWaiting((n) => n - 1);
      }
    }
    lastPlaced.current = takeInTurn();
    return lastPlaced.current;
  }, []);
  const forgetWaiting = useCallback((): void => {
    const { last, done, forgotten } = turns.current;
    if (last === Math.max(done, forgotten)) return;
    turns.current.forgotten = last;
    pushToast({
      kind: "info",
      message:
        "The project was loaded while images were still being read. They were not placed.",
    });
  }, [pushToast]);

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
      return inTurn(reading, (read) => {
        if (read === null) return;
        const all = { ...read, refused: [...refused, ...read.refused] };
        const notices = importNotices(all, takeIn(read));
        for (const notice of notices) pushToast(notice);
      });
    },
    [api, inTurn, pushToast],
  );

  const place = useCallback(
    (paths: readonly string[], panelId: string | null): Promise<void> => {
      const meant = panelOf(panelId);
      return readInTurn(paths, ({ files }) => {
        const start =
          meant === undefined
            ? firstEmptyPanel(current().panels)
            : panelFor(meant);
        if (typeof start !== "string") return placeOpened(files, start);
        noteRead(files);
        return files.length > 0 ? [notPlaced(start, files, current())] : [];
      });
    },
    [current, noteRead, panelFor, panelOf, placeOpened, readInTurn],
  );

  const placePicked = useCallback(
    (files: readonly OpenedImageDto[], panelId: string): Promise<void> =>
      inTurn(Promise.resolve(), () => {
        // The panel can be filled, hidden or gone since it was clicked. It was
        // picked for being empty, so nothing in it may be replaced.
        const panel = panelOf(panelId);
        const isEmpty = panel !== undefined && isEmptyPanel(panel);
        const start = isEmpty ? panel : firstEmptyPanel(current().panels);
        const messages = placeOpened(files, start);
        for (const message of messages) pushToast({ kind: "info", message });
      }),
    [inTurn, current, panelOf, placeOpened, pushToast],
  );

  const addOpened = useCallback(
    (files: readonly OpenedImageDto[]): void => {
      if (files.length === 0) return;
      noteRead(files);
      const { pool } = current();
      const listed = new Set(pool.map(keyOf));
      const added = files.filter((file) => !listed.has(keyOf(file)));
      insert(importImages(poolItemsFrom(added, typedScales())));
      reveal(files.map((file) => file.filePath));
    },
    [current, insert, reveal, noteRead, typedScales],
  );

  const drop = useCallback(
    (files: readonly File[], panelId: string | null): Promise<void> => {
      const meant = panelOf(panelId);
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
        const start = meant === undefined ? null : panelFor(meant);
        if (typeof start === "object" && start !== null) {
          return placeOpened(read.files, start);
        }
        addOpened(read.files);
        if (start === null || read.files.length === 0) return [];
        const why = start ?? noRoomIn(current());
        return [notPlaced(why, read.files, current())];
      }
      return readInTurn(
        paths.filter((path) => path !== ""),
        takeIn,
        notOnDisk,
      );
    },
    [
      api,
      current,
      panelFor,
      panelOf,
      readInTurn,
      openFolder,
      placeOpened,
      addOpened,
    ],
  );

  return useMemo(
    () => ({
      place,
      placePicked,
      drop,
      addOpened,
      isPlacing: waiting > 0,
      forgetWaiting,
    }),
    [place, placePicked, drop, addOpened, waiting, forgetWaiting],
  );
}

function keyOf(file: Pick<OpenedImageDto, "filePath" | "realPath">): string {
  return fileKey(file.filePath, file.realPath);
}

/** Files only go to panels after the first one, so earlier ones can be empty. */
function noRoomIn({ panels }: Pick<FigureState, "panels">): string {
  return firstEmptyPanel(panels) === undefined
    ? "Not enough empty panels"
    : "No empty panels after this one";
}

/**
 * Those that joined the project all the same are in "Other images". Any others
 * stay where they came from, which is then the one thing true of all.
 */
function notPlaced(
  why: string,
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
  return `${why}: ${images} ${where}.`;
}
