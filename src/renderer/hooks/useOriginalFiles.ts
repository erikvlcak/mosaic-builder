import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type MutableRefObject,
} from "react";
import { changeNotes } from "../image/changed-on-disk";
import { oneMessage } from "../image/picked-files";
import type { FigureState } from "../model/figure-state";
import type { OriginalFile } from "../model/original-file";
import { fileKey } from "../model/paths";
import type { ImagePoolItem } from "../model/pool";
import {
  NO_TYPED_SCALES,
  rememberScales,
  typedScaleFor,
  type TypedScales,
} from "../model/typed-scales";
import type { useHistoryReducer } from "../state/use-history-reducer";
import type { Toast } from "./useToasts";

export interface OriginalFiles {
  /**
   * For every reading of a file: tells its images what it holds now. Gives a
   * sentence for each file that isn't the one the user added.
   */
  refresh: (this: void, files: readonly OriginalFile[]) => string[];
  /** `refresh`, and says so. */
  noteRead: (this: void, files: readonly OriginalFile[]) => void;
  /** Those typed in this tab, for a file that is placed again. */
  typedScales: (this: void) => TypedScales;
  /** For another project in the tab. */
  forgetScales: (this: void) => void;
  /** `history.setOpenFolders`, and names the typed scales that it takes out. */
  setOpenFolders: (this: void, open: readonly string[]) => void;
}

/** Keeps a document's images true to their files (scale of a picture). */
export function useOriginalFiles({
  pool,
  history: { current, refreshFiles, setOpenFolders: open },
  cleanRef,
  setCleanState,
  pushToast,
}: {
  pool: readonly ImagePoolItem[];
  history: Pick<
    ReturnType<typeof useHistoryReducer>[2],
    "current" | "refreshFiles" | "setOpenFolders"
  >;
  cleanRef: MutableRefObject<FigureState>;
  setCleanState: (state: FigureState) => void;
  pushToast: (t: Omit<Toast, "id">) => void;
}): OriginalFiles {
  const warn = useCallback(
    (notes: readonly string[]): void => {
      if (notes.length === 0) return;
      pushToast({ kind: "warning", message: oneMessage(notes) });
    },
    [pushToast],
  );

  const refresh = useCallback(
    (files: readonly OriginalFile[]): string[] => {
      if (files.length === 0) return [];
      const before = current().pool;
      cleanRef.current = refreshFiles(files, cleanRef.current);
      setCleanState(cleanRef.current);
      return changeNotes(before, current().pool);
    },
    [current, refreshFiles, cleanRef, setCleanState],
  );
  const noteRead = useCallback(
    (files: readonly OriginalFile[]): void => warn(refresh(files)),
    [refresh, warn],
  );

  const scalesRef = useRef<TypedScales>(NO_TYPED_SCALES);
  const typedScales = useCallback((): TypedScales => {
    scalesRef.current = rememberScales(scalesRef.current, current().pool);
    return scalesRef.current;
  }, [current]);
  useEffect(() => {
    typedScales();
  }, [typedScales, pool]);
  const forgetScales = useCallback((): void => {
    scalesRef.current = NO_TYPED_SCALES;
  }, []);

  const setOpenFolders = useCallback(
    (folders: readonly string[]): void => {
      const before = current().pool;
      const scales = typedScales();
      open(folders);
      const kept = new Set(current().pool.map(keyOf));
      const names = before
        .filter((item) => !kept.has(keyOf(item)))
        .filter((item) => typedScaleFor(scales, item) !== undefined)
        .map((item) => item.filename);
      warn(names.map(movedToTree));
    },
    [current, typedScales, open, warn],
  );

  return useMemo(
    () => ({ refresh, noteRead, typedScales, forgetScales, setOpenFolders }),
    [refresh, noteRead, typedScales, forgetScales, setOpenFolders],
  );
}

function keyOf({ filePath, realPath }: ImagePoolItem): string {
  return fileKey(filePath, realPath);
}

function movedToTree(filename: string): string {
  return `${filename} is now in the folder tree instead of Other images. Its typed scale is kept until you close this tab, and saved only while a panel shows the image.`;
}
