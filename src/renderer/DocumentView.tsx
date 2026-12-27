import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal, flushSync } from "react-dom";
import type {
  ChangedOriginal,
  ExportFormat,
  MenuEvent,
  OpenedImageDto,
} from "../preload/api";
import { EditorCanvas } from "./components/Canvas/EditorCanvas";
import { FigureStops } from "./components/Canvas/FigureStops";
import { ExportMenu } from "./components/Toolbar/ExportMenu";
import { GridControls } from "./components/Toolbar/GridControls";
import { MergeControls } from "./components/Toolbar/MergeControls";
import {
  StyleControls,
  type StylePopoverId,
} from "./components/Toolbar/StyleControls";
import {
  AnnotationToolbar,
  type Tool,
} from "./components/Toolbar/AnnotationToolbar";
import {
  DocumentMenu,
  type MenuEnv,
} from "./components/ContextMenu/DocumentMenu";
import { menuCommands } from "./components/ContextMenu/menu-commands";
import {
  AnnotationInteractionLayer,
  type AnnotationLayerHandle,
} from "./components/Annotations/AnnotationInteractionLayer";
import {
  newScaleBar,
  nudgePatch,
} from "./components/Annotations/new-annotation";
import { CalibrationModal } from "./components/Annotations/CalibrationModal";
import { RelinkModal } from "./components/Modals/RelinkModal";
import { CropImageModal } from "./components/Modals/CropImageModal";
import { FilePanel } from "./components/FileTree/FilePanel";
import { PropertiesPanel } from "./components/Properties/PropertiesPanel";
import { HintBar, type HintContext } from "./components/StatusHints/HintBar";
import { GLYPHS } from "./platform/shortcuts";
import { GridCells, type DropEvent } from "./components/Grid/GridCells";
import { FrameChrome } from "./components/Grid/FrameChrome";
import { SelectedPanelHandles } from "./components/Grid/SelectedPanelHandles";
import type { DragPayload } from "./dnd/drag-payload";
import {
  type PanelInteraction,
  demoteEditingIfUnframable,
  editingIdOf,
  focusedIdOf,
  type Framing,
  framingOf,
  selectedIdOf,
} from "./model/panel-interaction";
import { sameFolders, type FolderSet } from "./model/folders";
import { otherImages } from "./model/other-images";
import { messageOf } from "./model/message-of";
import { isEmptyPanel, type Panel } from "./model/panels";
import { foldersTo, pathKey, samePath } from "./model/paths";
import {
  imagesOf,
  panelsShowing,
  usedFiles,
  usedFolders,
} from "./model/used-files";
import {
  initialFigureState,
  figureReducer,
  type FigureState,
} from "./model/figure-state";
import {
  type DefaultSymbolStyle,
  initialDefaultSymbolStyle,
} from "./model/default-symbol-style";
import {
  type DefaultTextStyle,
  initialDefaultTextStyle,
} from "./model/default-text-style";
import {
  type DefaultScalebarStyle,
  initialDefaultScalebarStyle,
} from "./model/default-scalebar-style";
import {
  resizeGrid,
  setGutterPx,
  setGutterColor,
  setOuterGutter,
  mergeCells,
  unmergePanelAction,
  rotatePanel90,
  flipPanelH,
  flipPanelV,
  resetPanelTransform,
  bulkRemoveAnnos,
  restorePanelAt,
  setTrackWeightAction,
  resizePanelFreeformAction,
  resetToUniformGridAction,
  relinkPoolImage,
  removeFromPool,
  resetToState,
  addAnnotation,
  setPanelCrop,
  unplacePanel,
  unplacePanels,
  updateAnnotation,
} from "./model/figure-actions";
import { useHistoryReducer } from "./state/use-history-reducer";
import { isDirty } from "./state/dirty";
import { projectStateFrom } from "./state/load-project";
import {
  emptySelection,
  replaceSelection,
  singleSelectedId,
} from "./state/anno-selection";
import type { ImagePoolItem } from "./model/pool";
import { deriveFigure } from "./model/figure-derivations";
import {
  barsTooLong,
  gridHitAt,
  gutterStrips,
  hitFigureOf,
  isUserAnno,
} from "./interaction/figure-hit";
import type { LabelTextField } from "./components/Properties/inputs/TextField";
import type { CanvasSelection } from "./interaction/menu-target";
import {
  DEFAULT_EXPORT_SETTINGS,
  type ExportSettings,
} from "./export/export-options";
import { relinkNotes } from "./image/changed-on-disk";
import { importNotices, oneMessage } from "./image/picked-files";
import type { PreviewStore } from "./image/preview-store";
import { dispatchDrop } from "./dnd/dispatch-drop";
import { canBeMarked, canMergeSelection, imagePanelsIn } from "./model/merge";
import { useDocumentFolders } from "./hooks/useDocumentFolders";
import type { FolderMemory } from "./folders/useFolderMemory";
import { stopMenuPress, useDocumentMenu } from "./hooks/useDocumentMenu";
import { useMergeSelection } from "./hooks/useMergeSelection";
import { useDropPreview } from "./hooks/useDropPreview";
import { useFieldCommit } from "./hooks/useFieldCommit";
import { useFileDrops } from "./hooks/useFileDrops";
import { useFilePlacement } from "./hooks/useFilePlacement";
import {
  useKeyboardShortcuts,
  type ShortcutHandlers,
} from "./hooks/useKeyboardShortcuts";
import { routeDocumentMenuEvent } from "./hooks/useMenuEvents";
import { useFigureExport } from "./hooks/useFigureExport";
import { useOpenFields } from "./hooks/useOpenFields";
import { changeTyping } from "./hooks/change-typing";
import { useOpenDrag } from "./interaction/useOpenDrag";
import { usePlaceableFiles } from "./hooks/usePlaceableFiles";
import { useOriginalFiles } from "./hooks/useOriginalFiles";
import { useUnreadableNotices } from "./hooks/useUnreadableNotices";
import { useWorkingCopies } from "./hooks/useWorkingCopies";
import type { OriginalFile } from "./model/original-file";
import { foldersFrom, toMosaicFile } from "./model/serialize";
import { APP_VERSION } from "./app-version";
import type { Toast } from "./hooks/useToasts";
import { useCanvasZoom } from "./hooks/useCanvasZoom";
import { useRafHover } from "./hooks/useRafHover";
import { useSameValue } from "./hooks/useSameValue";
import {
  InteractionProvider,
  useSpaceHeldState,
} from "./interaction/InteractionContext";
import { useViewportGestures } from "./interaction/useViewportGestures";
import {
  useFrameGestures,
  type FrameTarget,
} from "./interaction/useFrameGestures";
import { resolveEscape } from "./interaction/resolve";
import { ZoomControls } from "./components/Toolbar/ZoomControls";
import { computeExportScale } from "./render/export-scale";
import type { EffectiveTheme } from "./theme/theme";
import { basename } from "./basename";
import { DocumentActiveContext } from "./tabs/DocumentActiveContext";
import { figureId, tabId as idOfTab, tabTitle } from "./tabs/tab-model";
import type {
  DocumentHandle,
  DocumentMeta,
  LoadedProject,
} from "./tabs/useTabs";

const CANVAS_BG = "#FFFFFF";
const FIGURE_PX_W = 800;
const FIGURE_PX_H = 600;
const FIGURE_CANVAS = {
  widthPx: FIGURE_PX_W,
  heightPx: FIGURE_PX_H,
  background: CANVAS_BG,
};

/** The tab's project file as the last save or load left it. */
interface ProjectFile {
  path: string;
  version: string;
  createdAt: string;
}

export interface DocumentViewProps {
  tabId: string;
  untitledN: number;
  /** Only the active tab listens to window-level input (design D15). */
  isActive: boolean;
  /** Loaded once on mount: Open into a new tab (design D13). */
  initialLoad: LoadedProject | null;
  /** The open folders of a new figure (file tree, design D11). */
  initialFolders: FolderSet;
  /** Shared by all tabs. */
  folderMemory: FolderMemory;
  theme: EffectiveTheme;
  pushToast: (t: Omit<Toast, "id">) => string;
  /** Shared by all tabs. */
  previews: PreviewStore;
  /** Of the left panel, also shared. */
  panelWidth: number;
  onPanelWidthChange: (width: number) => void;
  /** The shell's top-bar slots the active document portals its controls into. */
  barLeft: HTMLElement | null;
  barRight: HTMLElement | null;
  onRegister: (tabId: string, handle: DocumentHandle | null) => void;
  onMetaChange: (tabId: string, meta: DocumentMeta) => void;
  /** The project files that the other tabs have. */
  pathsOfOthers: (tabId: string) => string[];
  /** The files of all tabs' images. */
  picturesInUse: () => string[];
}

/**
 * One open figure: everything that was per-document in the old single-window
 * App (design D15, D16). Background tabs stay mounted with display:none so
 * undo history, decoded images, zoom and selection survive a switch.
 */
// Memoized: every toast and tab change renders the shell, and all tabs stay
// mounted.
export const DocumentView = memo(function DocumentView({
  tabId,
  untitledN,
  isActive,
  initialLoad,
  initialFolders,
  folderMemory,
  theme: effectiveTheme,
  pushToast,
  previews,
  panelWidth,
  onPanelWidthChange,
  barLeft,
  barRight,
  onRegister,
  onMetaChange,
  pathsOfOthers,
  picturesInUse,
}: DocumentViewProps): JSX.Element {
  const [state, dispatch, history] = useHistoryReducer(
    initialFigureState(),
    initialFolders.open,
  );
  // Unsaved-changes tracking. `cleanState` marks the last clean point (tab
  // creation / save / load); the document is dirty when the live state is a
  // different reference. See state/dirty.ts for why reference identity is the
  // right signal. It is state, not a ref, so a save that changes nothing
  // else still re-renders the dirty dot away.
  const [cleanState, setCleanState] = useState<FigureState>(state);
  // These say the same without waiting for a render: a save that waited for
  // another one goes on at once, and so does the question before a close.
  const cleanRef = useRef(state);
  const fileRef = useRef<ProjectFile | null>(null);
  const originals = useOriginalFiles({
    pool: state.pool,
    history,
    cleanRef,
    setCleanState,
    pushToast,
  });
  const { refresh: refreshOriginals, noteRead, forgetScales } = originals;
  const {
    bitmaps,
    status: imageStatus,
    reasons,
    stamps,
    progress,
    reload: reloadPictures,
    retryFailed,
  } = useWorkingCopies(
    state.pool,
    useCallback((file: OriginalFile) => noteRead([file]), [noteRead]),
  );
  useUnreadableNotices({ pool: state.pool, reasons, progress, pushToast });
  useEffect(() => {
    if (!isActive) return;
    retryFailed();
    window.addEventListener("focus", retryFailed);
    return () => window.removeEventListener("focus", retryFailed);
  }, [isActive, retryFailed]);
  const folders = useDocumentFolders({
    api: window.api,
    initial: initialFolders,
    isActive,
    pushToast,
    onOpened: folderMemory.noteOpened,
    onOpenChange: originals.setOpenFolders,
  });
  const openFolders = folders.folders.open;
  const { noteOpenSet } = folderMemory;
  useEffect(() => {
    if (isActive) noteOpenSet(folders.folders);
  }, [isActive, noteOpenSet, folders.folders]);
  // Each move of a pan or zoom makes new panels, and the left panel can have
  // thousands of rows to draw again.
  const panelImages = useSameValue(
    state.panels.map(({ imageId }) => ({ imageId })),
  );
  const { rows: treeRows, canShow } = folders;
  // The status is new with every picture that loads.
  const goneImages = useSameValue(
    [...imageStatus].flatMap(([id, is]) => (is === "missing" ? [id] : [])),
  );
  const isInTree = useCallback(
    (path: string, { id }: ImagePoolItem): boolean =>
      canShow(path, goneImages.includes(id)),
    [canShow, goneImages],
  );
  const used = useMemo(() => {
    const shown = { pool: state.pool, panels: panelImages };
    const foldersOf = (path: string, item: ImagePoolItem): string[] =>
      isInTree(path, item) ? foldersTo(openFolders, path) : [];
    return {
      files: usedFiles(shown),
      folders: usedFolders(shown, foldersOf),
    };
  }, [state.pool, panelImages, isInTree, openFolders]);
  // Drag-and-drop preview state (UI-only — not in FigureState, not undoable).
  // Held here so the GridCells outline and the DropGhostLayer share truth.
  const [dragSource, setDragSource] = useState<DragPayload | null>(null);
  const [hoverPanelId, setHoverPanelId] = useState<string | null>(null);
  // `dragover` fires ~60×/s (and keeps firing on a stationary cursor). Each
  // hover change re-runs the drop preview through the reducer and repaints the
  // full-resolution canvas, so committing per-event starves the native drag
  // loop — the preview flickers and the drag ghost lags. Coalesce to one commit
  // per animation frame, deduped, and drive the drag handlers through this.
  const setHoverPanelRaf = useRafHover(setHoverPanelId);
  const [panelInteraction, setPanelInteraction] =
    useState<PanelInteraction>(null);
  const focusedPanelId = focusedIdOf(panelInteraction);
  const [activeTool, setActiveTool] = useState<Tool>("select");
  const [defaultSymbolStyle, setDefaultSymbolStyle] =
    useState<DefaultSymbolStyle>(initialDefaultSymbolStyle);
  const [defaultTextStyle, setDefaultTextStyle] = useState<DefaultTextStyle>(
    initialDefaultTextStyle,
  );
  const [defaultScalebarStyle, setDefaultScalebarStyle] =
    useState<DefaultScalebarStyle>(initialDefaultScalebarStyle);
  // UI-only, like the picker defaults above: at most one STYLE popover open.
  const [openStylePopover, setOpenStylePopover] =
    useState<StylePopoverId | null>(null);
  // A tab opened from a file is that file from its first render, before the
  // load lands: otherwise it would report itself untouched and
  // "Untitled", and a second Open could load into it or open the file twice.
  const [projectPath, setProjectPath] = useState<string | null>(
    initialLoad?.filePath ?? null,
  );
  const [missingImages, setMissingImages] = useState<
    { imageId: string; filename: string; attemptedPaths: string[] }[]
  >([]);
  const [selectedAnnotationIds, setSelectedAnnotationIds] = useState<
    ReadonlySet<string>
  >(() => emptySelection());
  const [calibratingImageId, setCalibratingImageId] = useState<string | null>(
    null,
  );
  // Guided scale-bar flow: the panel awaiting a scale bar once its image is
  // calibrated (set when the scale tool clicks an uncalibrated panel).
  const [pendingScalebar, setPendingScalebar] = useState<{
    panelId: string;
    keepArmed: boolean;
  } | null>(null);
  const [croppingPanelId, setCroppingPanelId] = useState<string | null>(null);
  const isModalOpen =
    calibratingImageId !== null ||
    croppingPanelId !== null ||
    missingImages.length > 0;
  /** An open window has the keyboard, and the figure behind it gets no key. */
  const hasKeys = isActive && !isModalOpen;
  // Space = hand tool (viewport pan override). Owned here, provided to
  // deep handlers via InteractionProvider.
  const spaceHeld = useSpaceHeldState(hasKeys);
  const [annotationEditing, setAnnotationEditing] = useState<boolean>(false);
  const { place, placePicked, drop, addOpened, isPlacing, forgetWaiting } =
    useFilePlacement({
      api: window.api,
      current: history.current,
      insert: history.insert,
      openFolder: folders.open,
      reveal: folders.reveal,
      noteFound: folders.noteFound,
      noteRead,
      typedScales: originals.typedScales,
      pushToast,
    });
  const others = useMemo(
    () => otherImages(state.pool, isInTree),
    [state.pool, isInTree],
  );
  const {
    placeable,
    dragged: draggedFile,
    hasSelection: hasSelectedFiles,
    clearSelection: clearSelectedFiles,
    placeSelected: placeSelectedFiles,
  } = usePlaceableFiles({
    files: useMemo(
      () => [...treeRows.filter((row) => row.kind === "file"), ...others],
      [treeRows, others],
    ),
    previews,
    place,
    onDragEnd: setHoverPanelRaf.clear,
    isActive,
  });
  // Session-only; shared by the toolbar menu and the native menu's exports,
  // which use the current stored values.
  const [exportSettings, setExportSettings] = useState<ExportSettings>(
    DEFAULT_EXPORT_SETTINGS,
  );
  const stateRef = useRef<FigureState>(state);
  stateRef.current = state;
  const scrollRef = useRef<HTMLElement | null>(null);
  // The cssW × cssH canvas box inside the scroll pane — panel rects are
  // relative to it (frame gestures hit-test against it).
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const annotationLayerRef = useRef<AnnotationLayerHandle | null>(null);

  const imagesByIdMemo = useMemo<Map<string, ImagePoolItem>>(() => {
    const m = new Map<string, ImagePoolItem>();
    for (const item of state.pool) m.set(item.id, item);
    return m;
  }, [state.pool]);

  // sourceScale drives BOTH the editor backing store and the zoom % mapping.
  // The model stays a fixed FIGURE_PX_W × FIGURE_PX_H — only the backing store
  // and the on-screen CSS box scale.
  //
  // Sized from PLACED images only — one that waits in the left panel must not
  // grow the canvas (the user reads that as it "expanding for no reason").
  const sourceScale = useMemo(
    () =>
      computeExportScale(
        state.panels,
        imagesByIdMemo,
        {
          rows: state.rows,
          cols: state.cols,
          gutterPx: state.gutterPx,
          outerGutter: state.outerGutter,
        },
        { widthPx: FIGURE_PX_W, heightPx: FIGURE_PX_H },
      ),
    [
      imagesByIdMemo,
      state.panels,
      state.rows,
      state.cols,
      state.gutterPx,
      state.outerGutter,
    ],
  );

  const zoom = useCanvasZoom({
    figureRef: wrapperRef as React.RefObject<HTMLElement>,
    scrollRef: scrollRef as React.RefObject<HTMLElement>,
    sourceScale,
    modelW: FIGURE_PX_W,
    modelH: FIGURE_PX_H,
  });

  // Load dispatches a reducer action, so the clean state lands on the *next*
  // render — `state` in this closure is still stale. This flag defers the
  // clean-marking to the effect below, which runs after that render settles.
  const markCleanNextRef = useRef(false);
  // Those in the file. A figure without a file has nothing to save them in.
  const [savedFolders, setSavedFolders] = useState<readonly string[]>([]);
  const savedFoldersRef = useRef<readonly string[]>([]);
  const openFields = useOpenFields(isActive);
  const dirty =
    isDirty(history.finished(), cleanState) ||
    openFields.hasUnsaved ||
    (projectPath !== null && !sameFolders(openFolders, savedFolders));
  // "Untouched" (no path, never edited) lets Open load into this tab.
  const createdStateRef = useRef(state);
  const untouched =
    initialLoad === null &&
    projectPath === null &&
    !openFields.hasUnsaved &&
    !isPlacing &&
    state === createdStateRef.current;
  const docName = tabTitle({ untitledN, path: projectPath });
  useEffect(() => {
    // A project opened into a new tab loads while the tab mounts, and
    // StrictMode then runs this once more before the loaded state renders.
    if (!markCleanNextRef.current || state === createdStateRef.current) return;
    markCleanNextRef.current = false;
    cleanRef.current = state;
    setCleanState(state);
  }, [state]);
  // As `onUndo` and `onRedo` below: a window and an open field take them too.
  const isTyping = isModalOpen || openFields.hasOpen;
  const canUndo = isTyping || history.canUndo;
  const canRedo = isTyping || history.canRedo;
  useEffect(() => {
    onMetaChange(tabId, {
      path: projectPath,
      dirty,
      untouched,
      canUndo,
      canRedo,
    });
  }, [onMetaChange, tabId, projectPath, dirty, untouched, canUndo, canRedo]);

  const selection = useMergeSelection(state.panels);

  // Live drag preview: when the cursor is over a valid drop target, compute
  // the state that *would* result if the user released here and use that
  // for figure derivation. The render pipeline then paints the dragged
  // image into its target panel at the same dimensions / transform it
  // would have post-drop, so the user sees the real thing — not a ghost.
  // GridCells still consumes the real `state` (so chrome reflects reality
  // and the dashed invalid-drop outline still works on the hovered panel).
  const previewState = useMemo((): FigureState | null => {
    if (dragSource === null || hoverPanelId === null) return null;
    const action = dispatchDrop(state, {
      from: dragSource,
      targetPanelId: hoverPanelId,
    });
    if (action === null) return null;
    return figureReducer(state, action);
  }, [state, dragSource, hoverPanelId]);

  const dropPreview = useDropPreview({
    previews,
    file: draggedFile,
    panelId: hoverPanelId,
    state,
    pictures: bitmaps,
  });
  const shownState = dropPreview?.state ?? previewState ?? state;

  const figure = useMemo(
    () => deriveFigure(shownState, { canvas: FIGURE_CANVAS }),
    [shownState],
  );

  const isPickingRef = useRef(false);
  const pickImages = useCallback(async (): Promise<
    readonly OpenedImageDto[]
  > => {
    if (isPickingRef.current) return [];
    isPickingRef.current = true;
    let result;
    try {
      result = await window.api.openImages();
    } catch (err) {
      pushToast({
        kind: "error",
        message: messageOf(err),
      });
      return [];
    } finally {
      isPickingRef.current = false;
    }
    if (result.canceled) return [];
    for (const notice of importNotices(result)) pushToast(notice);
    return result.files;
  }, [pushToast]);

  const onAddImagesClick = useCallback(async (): Promise<void> => {
    addOpened(await pickImages());
  }, [addOpened, pickImages]);

  const removeImages = useCallback(
    (imageIds: readonly string[]): void => dispatch(removeFromPool(imageIds)),
    [dispatch],
  );

  const onDrop = useCallback(
    (ev: DropEvent): void => {
      // Drops can arrive via GridCells per-panel handlers OR via the
      // annotation layer's passthrough (zIndex: 3 sits above the grid).
      // Either way, clear preview state so the ghost layer disappears.
      setHoverPanelRaf.clear();
      setDragSource(null);
      const action = dispatchDrop(stateRef.current, ev);
      if (action === null) return;
      const from = ev.from.panelId;
      const to = ev.targetPanelId;
      const isSwap = stateRef.current.panels.some(
        (p) => p.id === to && p.imageId !== undefined,
      );
      dispatch(action);
      // The selection goes along with the picture, whichever of the two it is.
      setPanelInteraction((pi) => {
        const focused = focusedIdOf(pi);
        if (focused === from) return { mode: "selected", panelId: to };
        return focused === to && isSwap
          ? { mode: "selected", panelId: from }
          : pi;
      });
    },
    [dispatch, setHoverPanelRaf],
  );

  const onMerge = useCallback(() => {
    const cells = selection.asCoords();
    const { panels, pool } = stateRef.current;
    const check = canMergeSelection(panels, cells);
    if (!check.ok) return;
    const [kept, ...others] = imagePanelsIn(panels, check.rect);
    dispatch(mergeCells(cells));
    selection.clear();
    if (others.length > 0) {
      const name = pool.find((item) => item.id === kept?.imageId)?.filename;
      const taken =
        others.length === 1
          ? "1 other image was"
          : `${others.length} other images were`;
      pushToast({
        kind: "info",
        message: `The merged panel keeps ${name}. ${taken} taken out of the figure.`,
      });
    }
    // The merged panel is a new one. Undo would bring an old one back selected.
    setPanelInteraction((pi) => {
      const focused = focusedIdOf(pi);
      return focused !== null && selection.isSelected(focused) ? null : pi;
    });
  }, [selection, dispatch, pushToast]);

  const unmerge = useCallback(
    (panelId: string) => {
      dispatch(unmergePanelAction(panelId));
      setPanelInteraction(null);
    },
    [dispatch],
  );

  const onUnmerge = useCallback(() => {
    if (focusedPanelId === null) return;
    const p = stateRef.current.panels.find((x) => x.id === focusedPanelId);
    if (p === undefined) return;
    if (p.rowSpan === 1 && p.colSpan === 1) return;
    unmerge(focusedPanelId);
  }, [focusedPanelId, unmerge]);

  const focusedPanel = useMemo(
    () =>
      focusedPanelId !== null
        ? state.panels.find((p) => p.id === focusedPanelId)
        : undefined,
    [state.panels, focusedPanelId],
  );

  const selectedImagePanel =
    focusedPanel?.imageId !== undefined ? focusedPanel : undefined;

  const currentFile = state.pool.find(
    (image) => image.id === selectedImagePanel?.imageId,
  )?.filePath;

  const fieldCommit = useFieldCommit(history.commit, 400, history.commitPause);
  // Stable across renders (useCallback in the hook); depend on this — not the
  // freshly-allocated `fieldCommit` object — in the target-change effect below.
  const flushFieldCommit = fieldCommit.flush;
  // Single-selected anno is only meaningful for the legacy properties-panel
  // path. With > 1 in the set, PropertiesPanel routes to MultiAnnoForm
  // instead and reads `selectedAnnotationIds` directly.
  const singleSelectedAnnoId = singleSelectedId(selectedAnnotationIds);
  const selectedAnno = useMemo(
    () =>
      singleSelectedAnnoId === null
        ? undefined
        : state.annotations.find((a) => a.id === singleSelectedAnnoId),
    [state.annotations, singleSelectedAnnoId],
  );
  // Delete and the other edits must not reach a label that nobody can see, and
  // one that Undo took away must not use up a key.
  useEffect(() => {
    const areLettersOn = figure.globalStyle.letters.enabled;
    const shown = new Set(
      figure.annotations
        .filter((a) => a.kind !== "letter" || areLettersOn)
        .map((a) => a.id),
    );
    setSelectedAnnotationIds((ids) => {
      const left = [...ids].filter((id) => shown.has(id));
      return left.length === ids.size ? ids : new Set(left);
    });
  }, [figure]);

  // Annotations for the multi-select form. Computed only when the set has
  // > 1 entry; otherwise we leave it undefined so PropertiesPanel falls
  // through to the single-select / global routing.
  const selectedAnnos = useMemo(() => {
    if (selectedAnnotationIds.size <= 1) return undefined;
    return state.annotations.filter((a) => selectedAnnotationIds.has(a.id));
  }, [state.annotations, selectedAnnotationIds]);

  // Spec 08: derived letters carry id `letter:<panelId>`. They aren't in
  // `state.annotations`, so the parent extracts the bound panel id and
  // passes it as a separate routing prop to PropertiesPanel.
  const selectedLetterPanelId = useMemo(() => {
    if (singleSelectedAnnoId === null) return undefined;
    if (!singleSelectedAnnoId.startsWith("letter:")) return undefined;
    return singleSelectedAnnoId.slice("letter:".length);
  }, [singleSelectedAnnoId]);

  // 1.3: PropertiesPanel shares one debounced `fieldCommit` across every
  // property form. Editing target A then target B inside the 400 ms window
  // would reset the shared timer and collapse two logically separate edits
  // into one undo step. Flush the pending commit whenever the edit target
  // changes so each target's edits seal into their own step. We flush
  // (rather than key the hook to the id) because unmount cleanup only clears
  // the timer — it never fires the pending commit, silently dropping the
  // first edit. `flush()` is a safe no-op when nothing is pending.
  useEffect(() => {
    flushFieldCommit();
  }, [singleSelectedAnnoId, focusedPanelId, flushFieldCommit]);

  const onRotate90 = useCallback(() => {
    if (selectedImagePanel === undefined) return;
    dispatch(rotatePanel90(selectedImagePanel.id));
  }, [selectedImagePanel, dispatch]);

  const onFlipH = useCallback(() => {
    if (selectedImagePanel === undefined) return;
    dispatch(flipPanelH(selectedImagePanel.id));
  }, [selectedImagePanel, dispatch]);

  const onFlipV = useCallback(() => {
    if (selectedImagePanel === undefined) return;
    dispatch(flipPanelV(selectedImagePanel.id));
  }, [selectedImagePanel, dispatch]);

  const onResetTransform = useCallback(() => {
    if (selectedImagePanel === undefined) return;
    dispatch(resetPanelTransform(selectedImagePanel.id));
  }, [selectedImagePanel, dispatch]);

  const onPanelSingleClick = useCallback(
    (panelId: string) => {
      setSelectedAnnotationIds((ids) =>
        ids.size === 0 ? ids : emptySelection(),
      );
      const panel = stateRef.current.panels.find((p) => p.id === panelId);
      const isEmpty = panel !== undefined && isEmptyPanel(panel);
      // Files that are selected go into it, as in a drop.
      if (isEmpty && placeSelectedFiles(panelId)) {
        setPanelInteraction({ mode: "selected", panelId });
        return;
      }
      // Single-click while already editing this same panel: no-op (stay
      // in editing so the user doesn't lose pan/zoom state mid-drag).
      if (
        panelInteraction !== null &&
        panelInteraction.mode === "editing" &&
        panelInteraction.panelId === panelId
      ) {
        return;
      }
      // Same shape for image and empty panels — empty panels can't drag
      // anyway (GridCells gates on `occupied`), but they still need
      // "selected" focus for the Unmerge action and properties panel.
      setPanelInteraction({ mode: "selected", panelId });
    },
    [panelInteraction, placeSelectedFiles],
  );

  // Click on an empty panel's browse zone. Selected files win: the user has
  // already said "place THIS", so popping an OS dialog would contradict them.
  const onPanelBrowseClick = useCallback(
    (panelId: string): void => {
      const panel = stateRef.current.panels.find((p) => p.id === panelId);
      if (panel === undefined || !isEmptyPanel(panel)) return;

      if (placeSelectedFiles(panelId)) {
        setPanelInteraction({ mode: "selected", panelId });
        return;
      }
      void pickImages().then((files) => {
        if (files.length === 0) return;
        void placePicked(files, panelId);
        setPanelInteraction({ mode: "selected", panelId });
      });
    },
    [pickImages, placePicked, placeSelectedFiles],
  );

  // Stretch fit has no framing degrees of freedom (the image always fills the
  // panel). The same without a picture: if it never came, the panel would be
  // stuck editing.
  const canFrame = useCallback(
    (panelId: string): boolean => {
      const panel = stateRef.current.panels.find((p) => p.id === panelId);
      return (
        panel?.imageId !== undefined &&
        framingOf(panel, bitmaps.has(panel.imageId)) === "possible"
      );
    },
    [bitmaps],
  );

  const onPanelDoubleClick = useCallback(
    (panelId: string) => {
      const panel = stateRef.current.panels.find((p) => p.id === panelId);
      if (panel === undefined || panel.imageId === undefined) return;
      setPanelInteraction({
        mode: canFrame(panelId) ? "editing" : "selected",
        panelId,
      });
    },
    [canFrame],
  );

  // Enter on a selected placed panel does what a double-click does.
  const onEnterFrame = useCallback(() => {
    const sid = selectedIdOf(panelInteraction);
    if (sid !== null) onPanelDoubleClick(sid);
  }, [panelInteraction, onPanelDoubleClick]);

  const dividerRects = useMemo(
    () => gutterStrips(state, FIGURE_PX_W, FIGURE_PX_H).map((s) => s.rect),
    [state],
  );
  const gridHit = useCallback(
    (fx: number, fy: number) =>
      gridHitAt(stateRef.current, FIGURE_PX_W, FIGURE_PX_H, fx, fy),
    [],
  );

  // The annotation layer covers empty panels, so their Shift-click comes from
  // there. As everywhere, a click and then a Shift-click take both.
  const onPanelShiftClick = useCallback(
    (panelId: string) => {
      const canMark = (id: string): boolean =>
        stateRef.current.panels.some((p) => p.id === id && canBeMarked(p));
      if (!canMark(panelId)) return;
      const first = selectedIdOf(panelInteraction);
      const isFirst =
        selection.selected.size === 0 && first !== null && first !== panelId;
      if (isFirst && canMark(first)) selection.toggle(first);
      selection.toggle(panelId);
    },
    [selection, panelInteraction],
  );

  const onHoleClick = useCallback(
    (row: number, col: number) => {
      dispatch(restorePanelAt(row, col));
      // Drop merge selection — clicking a hole shouldn't leave behind
      // ghost shift-click marks on neighboring cells.
      selection.clear();
    },
    [dispatch, selection],
  );

  const onTrackWeightChange = useCallback(
    (axis: "row" | "col", index: number, weight: number) => {
      dispatch(setTrackWeightAction(axis, index, weight));
    },
    [dispatch],
  );

  // After "Corner (all bars)" the Scale tool follows the figure's corner again,
  // so the next bar placed lands with the others (design D6).
  const onScalebarCornerAll = useCallback(
    () =>
      setDefaultScalebarStyle((prev) => ({ ...prev, cornerOverride: null })),
    [],
  );

  // Placement tools are one-shot: the annotation layer returns to Select
  // after a stamp commits. Stable so the memoized layer isn't re-rendered by
  // a fresh inline closure on every parent render.
  const onToolAutoReturn = useCallback(() => setActiveTool("select"), []);

  const { clear: clearCells } = selection;
  const clearSelections = useCallback(() => {
    clearCells();
    setPanelInteraction(null);
    setSelectedAnnotationIds(emptySelection());
    clearSelectedFiles();
  }, [clearCells, clearSelectedFiles]);

  const onGutterClick = useCallback(
    (isShift: boolean) => {
      if (!isShift) clearSelections();
    },
    [clearSelections],
  );

  // Where a press on the gray area began: moving the view ends in a click too.

  const labelTextRef = useRef<LabelTextField>(null);
  const onEditLabel = useCallback(() => {
    const field = labelTextRef.current;
    if (field === null) return;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }, []);

  // Esc unwinds ONE level per press. Modals, the inline text editor, the
  // scale-bar popover, and Frame mode all consume Esc before it reaches
  // this global handler; what remains is armed tool → selections → nothing
  // (resolveEscape is the written-down order).
  const onEscape = useCallback(() => {
    const intent = resolveEscape({
      // Frame-mode Esc is consumed by useFrameGestures, so frameMode is
      // effectively false here unless the frame hook yielded (armed tool).
      frameMode: false,
      toolArmed: activeTool !== "select",
      hasSelection:
        panelInteraction !== null ||
        selectedAnnotationIds.size > 0 ||
        selection.selected.size > 0 ||
        hasSelectedFiles(),
    });
    if (intent === "disarm-tool") {
      setActiveTool("select");
      return;
    }
    if (intent === "clear-selections") clearSelections();
  }, [
    activeTool,
    panelInteraction,
    selectedAnnotationIds,
    selection,
    hasSelectedFiles,
    clearSelections,
  ]);

  const removeAnnotations = useCallback(
    (ids: readonly string[]): void => {
      dispatch(bulkRemoveAnnos([...ids]));
      setSelectedAnnotationIds(emptySelection());
    },
    [dispatch],
  );

  // Returns true when the keystroke was consumed — annotations keep
  // priority over panel unplacing in useKeyboardShortcuts' Delete branch.
  const onDeleteAnnotation = useCallback((): boolean => {
    if (annotationEditing) return true; // an inline editor owns the keystroke
    if (selectedAnnotationIds.size === 0) return false;
    // Letters can't be removed, and stay selected when they are alone.
    const ids = [...selectedAnnotationIds].filter(
      (id) => !id.startsWith("letter:"),
    );
    if (ids.length > 0) removeAnnotations(ids);
    return true;
  }, [selectedAnnotationIds, annotationEditing, removeAnnotations]);

  // Delete/Backspace with a placed panel focused (and no annotation
  // selected): take the image out. The panel stays selected —
  // now empty — so the user can immediately drop a replacement.
  const onUnplacePanel = useCallback(() => {
    if (focusedPanelId === null) return;
    const panel = stateRef.current.panels.find((p) => p.id === focusedPanelId);
    if (panel === undefined || panel.imageId === undefined) return;
    dispatch(unplacePanel(focusedPanelId));
    history.commit();
    setPanelInteraction({ mode: "selected", panelId: focusedPanelId });
  }, [focusedPanelId, dispatch, history]);

  const cancelDrag = useOpenDrag(hasKeys, history.revert);
  // The Edit menu reaches the figure behind a window too. There, only what is
  // being typed in the window can be undone.
  const onUndo = (): void => {
    if (isModalOpen) changeTyping("undo");
    else if (!cancelDrag() && !openFields.undo()) history.undo();
  };
  const onRedo = (): void => {
    if (isModalOpen) changeTyping("redo");
    else if (!cancelDrag() && !openFields.redo()) history.redo();
  };

  const ignore = (): void => {};
  const onNudge = (dx: number, dy: number): boolean => {
    // Several presses can come between two renders.
    const now = history.current();
    const hitNow = hitFigureOf(
      deriveFigure(now, { canvas: FIGURE_CANVAS }),
      new Map(now.pool.map((item) => [item.id, item])),
    );
    const moving = hitNow.figure.annotations
      .filter(isUserAnno)
      .filter((a) => selectedAnnotationIds.has(a.id));
    if (moving.length === 0) return false;
    for (const anno of moving) {
      const patch = nudgePatch(anno, dx, dy, hitNow, moving.length === 1);
      if (patch !== null) dispatch(updateAnnotation(anno.id, patch));
    }
    fieldCommit.markDirty();
    return true;
  };

  const labelKeys: ShortcutHandlers = {
    // Letters belong to the label being typed, also while the caret is in the
    // form for its style.
    onMerge: ignore,
    onUnmerge: ignore,
    onEscape: openFields.cancel,
    onUndo,
    onRedo,
  };

  useKeyboardShortcuts(
    annotationEditing
      ? labelKeys
      : {
          onMerge,
          onUnmerge,
          onEscape,
          // The picture can still be selected behind a label.
          ...(selectedAnnotationIds.size === 0 && {
            onRotate90,
            onFlipH,
            onFlipV,
            onResetTransform,
          }),
          onDeleteAnnotation,
          onUnplacePanel,
          onEnterFrame,
          onNudge,
          onUndo,
          onRedo,
        },
    hasKeys,
  );

  const canMerge = useMemo(() => {
    const check = canMergeSelection(state.panels, selection.asCoords());
    return check.ok;
  }, [state.panels, selection]);

  const canUnmerge =
    focusedPanel !== undefined &&
    (focusedPanel.rowSpan > 1 || focusedPanel.colSpan > 1);

  // Computed once for the focused panel's rect, the annotation layer and the
  // right-click menu.
  const hit = useMemo(
    () => hitFigureOf(figure, imagesByIdMemo),
    [figure, imagesByIdMemo],
  );
  const panelRectsByIdMemo = hit.panelRectsById;
  const tooLongByPanel = useMemo(
    () => new Map(barsTooLong(hit).map(({ bar }) => [bar.panelId, bar.id])),
    [hit],
  );

  const onOriginalsMissing = useCallback((images: readonly ImagePoolItem[]) => {
    setMissingImages(
      images.map(({ id, filename, filePath }) => ({
        imageId: id,
        filename,
        attemptedPaths: [filePath],
      })),
    );
  }, []);

  const onOriginalsChanged = useCallback(
    (changed: readonly ChangedOriginal[]) => {
      refreshOriginals(
        changed.flatMap(({ imageId, header }) => {
          const item = stateRef.current.pool.find((p) => p.id === imageId);
          if (item === undefined || header === null) return [];
          return [{ ...header, filePath: item.filePath, mime: item.mime }];
        }),
      );
      reloadPictures(changed.map((c) => c.imageId));
    },
    [refreshOriginals, reloadPictures],
  );

  // One export hook shared by the toolbar menu AND the native menu-bar Export
  // items, so both call the same code and both report via toasts.
  const figureExport = useFigureExport({
    figure,
    pool: imagesByIdMemo,
    poolList: state.pool,
    settings: exportSettings,
    imageStatus,
    stamps,
    pushToast,
    onMissing: onOriginalsMissing,
    onChanged: onOriginalsChanged,
    picturesInUse,
    projectPath,
  });

  // Compute the focused panel's rect once for the interaction layer.
  const focusedPanelRect = useMemo(() => {
    if (selectedImagePanel === undefined) return null;
    return panelRectsByIdMemo.get(selectedImagePanel.id) ?? null;
  }, [panelRectsByIdMemo, selectedImagePanel]);

  const focusedBitmap =
    selectedImagePanel?.imageId !== undefined
      ? bitmaps.get(selectedImagePanel.imageId)
      : undefined;

  // Frame mode: the one true mode. Gestures retarget onto this target's
  // image, position-independently within the canvas pane.
  const frameTarget = useMemo((): FrameTarget | null => {
    if (editingIdOf(panelInteraction) === null) return null;
    if (selectedImagePanel?.transform === undefined) return null;
    if (selectedImagePanel.transform.fit === "stretch") return null;
    if (focusedPanelRect === null || focusedBitmap === undefined) return null;
    return {
      panelId: selectedImagePanel.id,
      panelRect: focusedPanelRect,
      transform: selectedImagePanel.transform,
      imageW: focusedBitmap.width,
      imageH: focusedBitmap.height,
    };
  }, [panelInteraction, selectedImagePanel, focusedPanelRect, focusedBitmap]);

  // When the framed panel can't be framed any more — its fit was set to Stretch,
  // or its picture turned out to be unreadable — Frame mode must not just
  // disappear visually (frameTarget already goes null): the interaction has to
  // drop from `editing` back to `selected`. A picture that is loading must NOT
  // demote: framing goes on when it is there.
  const canGoOnFraming = useMemo(() => {
    const id = editingIdOf(panelInteraction);
    const panel = state.panels.find((p) => p.id === id);
    if (panel?.imageId === undefined) return false;
    const status = imageStatus.get(panel.imageId);
    const isThere = status !== "unreadable" && status !== "missing";
    return framingOf(panel, isThere) === "possible";
  }, [panelInteraction, state.panels, imageStatus]);
  useEffect(() => {
    setPanelInteraction((pi) => demoteEditingIfUnframable(pi, canGoOnFraming));
  }, [canGoOnFraming]);
  // While it is loading, the panel is a selected one: it has its outline, and
  // the other pictures can be dragged.
  const shownInteraction = useMemo(
    () => demoteEditingIfUnframable(panelInteraction, frameTarget !== null),
    [panelInteraction, frameTarget],
  );

  const onExitFrame = useCallback(() => {
    // Esc unwinds one level: framing ends, the panel stays selected.
    setPanelInteraction((pi) =>
      pi !== null && pi.mode === "editing"
        ? { mode: "selected", panelId: pi.panelId }
        : pi,
    );
  }, []);

  const frame = useFrameGestures({
    scrollRef: scrollRef as React.RefObject<HTMLElement>,
    wrapperRef: wrapperRef as React.RefObject<HTMLElement>,
    target: frameTarget,
    transformNow: (panelId) =>
      history.current().panels.find((p) => p.id === panelId)?.transform,
    spaceHeld,
    toolArmed: activeTool !== "select",
    figurePxW: FIGURE_PX_W,
    figurePxH: FIGURE_PX_H,
    cssW: zoom.cssW,
    cssH: zoom.cssH,
    dispatch,
    onCommit: history.commit,
    onExit: onExitFrame,
    onClickBeside: (fx, fy, isShift) =>
      annotationLayerRef.current?.clickAt(fx, fy, isShift),
    enabled: hasKeys,
  });

  // The single owner of canvas-pane wheel + background-pan gestures.
  const viewport = useViewportGestures({
    scrollRef: scrollRef as React.RefObject<HTMLElement>,
    spaceHeld,
    frameMode: frameTarget !== null,
    onZoomWheel: zoom.wheelZoom,
    onFrameWheelPan: frame.wheelPan,
    onFrameWheelZoom: frame.wheelZoom,
    enabled: isActive,
  });

  // `history` is a new object on every render.
  const {
    commit: commitHistory,
    current: currentState,
    forFile: figureForFile,
    finished: figureFinished,
  } = history;
  const { settle: settleFields, isUnsaved: hasUnsavedField } = openFields;
  /** Ends what is being edited, and gives the state without open edits. */
  const settleEdits = useCallback((): FigureState => {
    settleFields("leave");
    flushFieldCommit();
    return commitHistory();
  }, [settleFields, flushFieldCommit, commitHistory]);
  /** The figure with what is being typed, whose field stays open. */
  const settleForFile = useCallback((): FigureState => {
    settleFields("stay");
    return figureForFile();
  }, [settleFields, figureForFile]);
  /** The images as they were before the open window located them. */
  const beforeLocatingRef = useRef(new Map<string, ImagePoolItem>());
  const onLocated = useCallback(
    (imageId: string, file: OriginalFile) => {
      const now = stateRef.current.pool.find((p) => p.id === imageId);
      if (now === undefined) return;
      const before = beforeLocatingRef.current.get(imageId) ?? now;
      beforeLocatingRef.current.set(imageId, before);
      dispatch(relinkPoolImage(imageId, file, before));
      // A new path loads by itself once the pool has it, and asking here would
      // still load the old one. Under the same path only the file came back,
      // which the pool can't show.
      if (now.filePath === file.filePath) reloadPictures([imageId]);
      const notes = relinkNotes([before], currentState().pool);
      if (notes.length > 0) {
        pushToast({ kind: "warning", message: oneMessage(notes) });
      }
    },
    [dispatch, reloadPictures, currentState, pushToast],
  );

  const fileDrops = useFileDrops({
    enabled: !isModalOpen,
    scrollRef: scrollRef as React.RefObject<HTMLElement>,
    wrapperRef: wrapperRef as React.RefObject<HTMLElement>,
    figurePxPerCssPx: FIGURE_PX_W / zoom.cssW,
    hit,
    setHoverPanel: setHoverPanelRaf,
    onDropFiles: (paths, panelId) => {
      clearSelectedFiles();
      void place(paths, panelId);
    },
    onDropFromSystem: (files, panelId) => void drop(files, panelId),
  });
  const documentMenu = useDocumentMenu({
    scrollRef: scrollRef as React.RefObject<HTMLElement>,
    wrapperRef: wrapperRef as React.RefObject<HTMLElement>,
    figurePxPerCssPx: FIGURE_PX_W / zoom.cssW,
    state,
    hit,
    framedPanelId: frameTarget?.panelId ?? null,
    selection: {
      panelId: focusedPanelId,
      annotationIds: selectedAnnotationIds,
      cells: selection.selected,
    },
    onSelect: ({ panelId, annotationIds, cells }: CanvasSelection) => {
      setPanelInteraction(
        panelId === null ? null : { mode: "selected", panelId },
      );
      setSelectedAnnotationIds(annotationIds);
      if (cells.size === 0) selection.clear();
      clearSelectedFiles();
    },
    onBeforeOpen: () => {
      settleEdits();
      setActiveTool("select");
      setOpenStylePopover(null);
    },
    keysEnabled: hasKeys,
  });
  const closeMenu = documentMenu.close;
  const menuTarget = documentMenu.menu?.target;
  const menuFile =
    menuTarget?.kind === "file" || menuTarget?.kind === "other-image"
      ? menuTarget.path
      : null;
  // The menu's files look selected while it is open, and no longer: a later
  // click on an empty panel would place them there.
  const shownFiles = useMemo(() => {
    if (menuFile === null) return placeable;
    const files = placeable.actions.filesOfMenu(menuFile);
    return {
      ...placeable,
      selected: new Set(files.map((file) => pathKey(file.path))),
    };
  }, [menuFile, placeable]);
  const removeFiles: MenuEnv["onRemoveFiles"] = (files, from) => {
    dispatch(
      from === "figure"
        ? unplacePanels(files.flatMap((file) => panelsShowing(state, file)))
        : removeFromPool(files.flatMap((file) => imagesOf(state, file))),
    );
    clearSelectedFiles();
  };
  const showOnDisk: (paths: readonly string[]) => Promise<void> = async (
    paths,
  ) => {
    const answers = await Promise.all(
      paths.map((path) => window.api.showInFolder(path)),
    );
    const problems = answers.filter((answer) => answer !== null);
    if (problems.length > 0) {
      pushToast({ kind: "error", message: oneMessage(problems) });
    }
  };

  const framingHere = (panel: Panel): Framing =>
    framingOf(panel, panel.imageId !== undefined && bitmaps.has(panel.imageId));
  const focusedFraming =
    focusedPanel === undefined ? "impossible" : framingHere(focusedPanel);

  // Hint bar context — a pure projection of the interaction state.
  const hintContext: HintContext = {
    spaceHeld,
    frameMode: frameTarget !== null,
    typingLabel: annotationEditing,
    toolArmed: activeTool !== "select",
    selection:
      focusedPanel === undefined
        ? "none"
        : focusedPanel.imageId !== undefined
          ? "placed-panel"
          : focusedPanel.hidden === true
            ? "hidden-panel"
            : "empty-panel",
    framing:
      focusedPanel !== undefined
        ? focusedFraming
        : state.panels.some((p) => framingHere(p) === "possible")
          ? "possible"
          : "impossible",
  };

  // Calibrate and Crop show the picture itself. Without it they say why and
  // leave nothing set, or their window would open by itself once it arrives.
  const requirePicture = useCallback(
    (imageId: string): boolean => {
      if (bitmaps.has(imageId)) return true;
      const item = imagesByIdMemo.get(imageId);
      if (item === undefined) return false;
      const status = imageStatus.get(imageId);
      pushToast(
        status === "unreadable" || status === "missing"
          ? { kind: "error", message: `Can't read ${item.filename}.` }
          : { kind: "info", message: `${item.filename} is still loading.` },
      );
      return false;
    },
    [bitmaps, imageStatus, imagesByIdMemo, pushToast],
  );

  const openCalibration = useCallback(
    (imageId: string) => {
      if (requirePicture(imageId)) setCalibratingImageId(imageId);
    },
    [requirePicture],
  );
  const onCalibrate = useCallback(() => {
    if (selectedImagePanel?.imageId !== undefined) {
      openCalibration(selectedImagePanel.imageId);
    }
  }, [selectedImagePanel, openCalibration]);

  // Scale tool clicked an uncalibrated panel: open the calibration modal for
  // its image and remember the panel so we can place the bar on success.
  const onRequestCalibration = useCallback(
    (imageId: string, panelId: string, keepArmed = false) => {
      if (!requirePicture(imageId)) return;
      setPendingScalebar({ panelId, keepArmed });
      setCalibratingImageId(imageId);
    },
    [requirePicture],
  );

  const selectAnnotation = useCallback(
    (id: string) => {
      setPanelInteraction(null);
      clearCells();
      setSelectedAnnotationIds(replaceSelection(id));
    },
    [clearCells],
  );

  /** For the keyboard: unlike a click, it never puts the selected files in. */
  const selectPanel = useCallback(
    (panelId: string | null) => {
      clearCells();
      setSelectedAnnotationIds(emptySelection());
      setPanelInteraction(
        panelId === null ? null : { mode: "selected", panelId },
      );
    },
    [clearCells],
  );

  const onOpenPanel = useCallback(
    (panelId: string) => {
      const panel = stateRef.current.panels.find((p) => p.id === panelId);
      if (panel?.imageId === undefined) onPanelBrowseClick(panelId);
      else if (editingIdOf(panelInteraction) === panelId) onExitFrame();
      else onPanelDoubleClick(panelId);
    },
    [onPanelBrowseClick, onPanelDoubleClick, onExitFrame, panelInteraction],
  );

  const addScaleBar = useCallback(
    (panelId: string) => {
      // The state of this moment: the calibration that asked for the bar may
      // not have been drawn yet.
      const now = currentState();
      const bar = newScaleBar(
        panelId,
        defaultScalebarStyle,
        hitFigureOf(
          deriveFigure(now, { canvas: FIGURE_CANVAS }),
          new Map(now.pool.map((item) => [item.id, item])),
        ),
      );
      if (bar === null) return;
      dispatch(addAnnotation(bar));
      history.commit();
    },
    [currentState, defaultScalebarStyle, dispatch, history],
  );

  // Calibration succeeded — if it was opened to add a scale bar, place the
  // bar the user originally asked for into the stashed panel.
  const onScalebarCalibrated = useCallback(() => {
    if (pendingScalebar === null) return;
    setPendingScalebar(null);
    addScaleBar(pendingScalebar.panelId);
    if (!pendingScalebar.keepArmed) onToolAutoReturn();
  }, [pendingScalebar, addScaleBar, onToolAutoReturn]);

  const menuOnlyCommands = menuCommands({
    state,
    dispatch,
    hit,
    symbolStyle: defaultSymbolStyle,
    wrapperRef,
    focusedPanelId,
    setPanelInteraction,
    selectAnnotations: setSelectedAnnotationIds,
    clearCellsAndFiles: () => {
      clearCells();
      clearSelectedFiles();
    },
    addScaleBar,
    scaleBarUnit: defaultScalebarStyle.lengthUnit,
    calibrateForScaleBar: onRequestCalibration,
  });

  const openCrop = useCallback(
    (panelId: string) => {
      const panel = stateRef.current.panels.find((p) => p.id === panelId);
      if (panel?.imageId === undefined || !requirePicture(panel.imageId))
        return;
      setCroppingPanelId(panelId);
    },
    [requirePicture],
  );
  const onCrop = useCallback(() => {
    if (selectedImagePanel !== undefined) openCrop(selectedImagePanel.id);
  }, [selectedImagePanel, openCrop]);

  // Save writes to the tab's own file; Save As (and an untitled tab) asks
  // main for a path. The tab keeps its path until a save succeeds (D12, D14).
  const writeProject = useCallback(
    async (asNew: boolean): Promise<boolean> => {
      // The caret can still be in a field: ⌘S doesn't take it away, nor does
      // the dialog that asks for a path or about unsaved changes.
      const written = settleForFile();
      const file = toMosaicFile({
        state: written,
        canvas: FIGURE_CANVAS,
        appVersion: APP_VERSION,
        folders: folders.folders,
        createdAt: fileRef.current?.createdAt,
      });
      const known = fileRef.current;
      const r = await window.api.saveProject({
        file,
        defaultName:
          known !== null ? basename(known.path) : `${docName}.mosaic`,
        openElsewhere: pathsOfOthers(tabId),
        ...(known !== null && !asNew
          ? { filePath: known.path, version: known.version }
          : {}),
      });
      if (!r.ok) {
        if (r.reason !== "canceled") {
          pushToast({
            kind: "error",
            message: `Save failed: ${r.message ?? r.reason}`,
          });
        }
        return false;
      }
      fileRef.current = {
        path: r.filePath,
        version: r.version,
        createdAt: file.createdAt,
      };
      setProjectPath(r.filePath);
      // Not the state of now: the user can have gone on during the write.
      cleanRef.current = written;
      setCleanState(written);
      savedFoldersRef.current = folders.folders.open;
      setSavedFolders(folders.folders.open);
      pushToast({ kind: "success", message: "Project saved" });
      return true;
    },
    [settleForFile, docName, folders.folders, pushToast, pathsOfOthers, tabId],
  );
  // One after the other: Save right after Save As belongs to the new file,
  // which the tab gets only when that has been written.
  const lastSave = useRef<Promise<unknown>>(Promise.resolve());
  const saveTo = useCallback((asNew: boolean): Promise<boolean> => {
    const save = lastSave.current.then(() =>
      latest.current.writeProject(asNew),
    );
    lastSave.current = save.catch(() => undefined);
    return save;
  }, []);
  const onSaveProject = useCallback(() => saveTo(false), [saveTo]);

  // New and Open never replace a document (design D13): the shell opens a
  // tab, or hands an untouched tab the project it picked.
  const { replaceAll: replaceFolders, noteFound: noteFoundFiles } = folders;
  const applyLoaded = useCallback(
    (r: LoadedProject): void => {
      const project = projectStateFrom(r);
      const saved = foldersFrom(r.folders);
      closeMenu();
      forgetScales();
      // They were meant for the figure that goes now. In the project, which can
      // have the same panels, they would replace pictures.
      forgetWaiting();
      dispatch(resetToState(project.state));
      replaceFolders(saved);
      const missing = new Set(r.missing.map(({ imageId }) => imageId));
      noteFoundFiles(
        r.images.flatMap(({ imageId, filePath }) =>
          missing.has(imageId) ? [] : [filePath],
        ),
      );
      savedFoldersRef.current = saved.open;
      setSavedFolders(saved.open);
      setPanelInteraction(null);
      clearCells();
      zoom.setView({ zoom: 1, mode: "fit" });
      fileRef.current = {
        path: r.filePath,
        version: r.version,
        createdAt: r.file.createdAt,
      };
      setProjectPath(r.filePath);
      setMissingImages(r.missing);
      // The loaded project is the new clean baseline (RESET_TO_STATE lands next
      // render, so defer the clean-mark).
      markCleanNextRef.current = true;
      if (project.notes.length > 0) {
        pushToast({ kind: "warning", message: oneMessage(project.notes) });
      }
      pushToast({
        kind: "success",
        message: `Loaded ${basename(r.filePath)}`,
      });
    },
    [
      dispatch,
      replaceFolders,
      pushToast,
      zoom,
      closeMenu,
      forgetScales,
      forgetWaiting,
      noteFoundFiles,
      clearCells,
    ],
  );

  const onSaveAs = useCallback(async () => {
    await saveTo(true);
  }, [saveTo]);

  // With what is being typed: the export goes by the figure of a render.
  const runExport = (format: ExportFormat): void => {
    flushSync(settleForFile);
    void latest.current.figureExport.run(format);
  };

  // The shell routes document-level menu events to the active tab's handle.
  const onMenuEvent = (ev: MenuEvent): void =>
    routeDocumentMenuEvent(ev, {
      onOpenFolder: () => void folders.pickAndOpen(),
      onSave: onSaveProject,
      onSaveAs,
      onExportPng: () => runExport("png"),
      onExportJpeg: () => runExport("jpeg"),
      onExportTiff: () => runExport("tiff"),
      onExportPdf: () => runExport("pdf"),
      onUndo,
      onRedo,
      // ⌘+/⌘−/⌘0/⌘1 live ONLY on the View menu (single-bound; the menu
      // accelerator consumes the keystroke and arrives here as an event).
      onZoomIn: zoom.zoomIn,
      onZoomOut: zoom.zoomOut,
      onZoomFit: zoom.fit,
      onZoomActual: zoom.actualSize,
    });
  // The handle the shell holds is registered once; it reads the latest
  // closures through this ref.
  const now = {
    onMenuEvent,
    writeProject,
    applyLoaded,
    folders,
    figureExport,
    isModalOpen,
    drop,
  };
  const latest = useRef(now);
  latest.current = now;
  // In the step that makes the tab the active one: a menu command that comes
  // before a later effect would be lost.
  useLayoutEffect(() => {
    onRegister(tabId, {
      handleMenuEvent: (ev) => latest.current.onMenuEvent(ev),
      save: () => saveTo(false),
      isDirty: () =>
        isDirty(figureFinished(), cleanRef.current) ||
        hasUnsavedField() ||
        (fileRef.current !== null &&
          !sameFolders(
            latest.current.folders.folders.open,
            savedFoldersRef.current,
          )),
      fileVersion: () => fileRef.current?.version ?? null,
      applyLoaded: (r) => latest.current.applyLoaded(r),
      openFolder: (folder) => latest.current.folders.open(folder),
      takesFiles: () => !latest.current.isModalOpen,
      dropFiles: (files) => void latest.current.drop(files, null),
      pictures: () => currentState().pool.map((item) => item.filePath),
    });
    return () => onRegister(tabId, null);
  }, [
    onRegister,
    tabId,
    saveTo,
    figureFinished,
    hasUnsavedField,
    currentState,
  ]);

  // StrictMode runs effects twice; the ref keeps the load to one.
  const appliedLoadRef = useRef<LoadedProject | null>(null);
  useEffect(() => {
    if (initialLoad === null || appliedLoadRef.current === initialLoad) return;
    appliedLoadRef.current = initialLoad;
    latest.current.applyLoaded(initialLoad);
  }, [initialLoad]);

  // display:none drops the pane's scroll offset; put it back on return.
  const scrollPosRef = useRef({ left: 0, top: 0 });
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!isActive || el === null) return;
    el.scrollLeft = scrollPosRef.current.left;
    el.scrollTop = scrollPosRef.current.top;
  }, [isActive]);

  const calibratingBitmap =
    calibratingImageId !== null ? bitmaps.get(calibratingImageId) : undefined;
  const calibratingItem =
    calibratingImageId !== null
      ? imagesByIdMemo.get(calibratingImageId)
      : undefined;

  const croppingImageId = state.panels.find(
    (p) => p.id === croppingPanelId,
  )?.imageId;
  const croppingBitmap =
    croppingImageId !== undefined ? bitmaps.get(croppingImageId) : undefined;

  // The picture can go from under an open window, when its file changed and the
  // new one can't be read. The window closes for good: left set, its id would
  // open it again once the picture is back.
  useEffect(() => {
    if (calibratingBitmap !== undefined) return;
    setCalibratingImageId(null);
    setPendingScalebar(null);
  }, [calibratingImageId, calibratingBitmap]);
  useEffect(() => {
    if (croppingBitmap === undefined) setCroppingPanelId(null);
  }, [croppingPanelId, croppingBitmap]);

  const barControls = (
    <>
      <span className="toolbar-divider" aria-hidden="true" />
      <button
        type="button"
        className="btn"
        onClick={() => {
          void onSaveProject();
        }}
        data-testid="save-project"
      >
        Save
      </button>
      <span className="toolbar-divider" aria-hidden="true" />
      <button
        type="button"
        className="btn btn-icon"
        onClick={onUndo}
        disabled={!history.canUndo && !openFields.hasOpen}
        data-testid="undo-btn"
        title={`Undo (${GLYPHS.chord(GLYPHS.mod, "Z")})`}
        aria-label="Undo"
      >
        ↶ Undo
      </button>
      <button
        type="button"
        className="btn btn-icon"
        onClick={onRedo}
        disabled={!history.canRedo}
        data-testid="redo-btn"
        title={`Redo (${GLYPHS.chord(GLYPHS.shift, GLYPHS.mod, "Z")})`}
        aria-label="Redo"
      >
        ↷ Redo
      </button>
      <span
        className="app-doc-name"
        data-testid="doc-name"
        title={projectPath ?? "Unsaved figure"}
      >
        {docName}
        {dirty && (
          <span
            className="app-doc-dirty"
            data-testid="doc-dirty"
            aria-label="Unsaved changes"
            title="Unsaved changes"
          >
            {" "}
            •
          </span>
        )}
      </span>
    </>
  );

  return (
    <DocumentActiveContext.Provider value={isActive}>
      <openFields.Provider>
        <InteractionProvider spaceHeld={spaceHeld}>
          {/* Only the active tab fills the shell's top bar, so its Save, Undo,
          name and Export always act on the visible figure. */}
          {isActive && barLeft !== null && createPortal(barControls, barLeft)}
          {isActive &&
            barRight !== null &&
            createPortal(
              <ExportMenu
                options={figureExport.options}
                status={figureExport.status}
                settings={exportSettings}
                onSettingsChange={setExportSettings}
                onExport={runExport}
                onCancel={figureExport.cancel}
              />,
              barRight,
            )}
          <div
            className="document-view"
            role="tabpanel"
            id={figureId(tabId)}
            aria-labelledby={idOfTab(tabId)}
            {...fileDrops}
            style={{
              display: isActive ? "flex" : "none",
              flexDirection: "column",
              flex: 1,
              minHeight: 0,
            }}
          >
            <div className="tool-ribbon">
              <ToolGroup label="Grid">
                <GridControls
                  rows={state.rows}
                  cols={state.cols}
                  gutterPx={state.gutterPx}
                  gutterColor={state.gutterColor}
                  outerGutter={state.outerGutter}
                  onChangeRows={(rows) =>
                    dispatch(resizeGrid(rows, state.cols))
                  }
                  onChangeCols={(cols) =>
                    dispatch(resizeGrid(state.rows, cols))
                  }
                  onChangeGutterPx={(px) => {
                    dispatch(setGutterPx(px));
                    fieldCommit.markDirty();
                  }}
                  onChangeGutterColor={(c) => {
                    dispatch(setGutterColor(c));
                    fieldCommit.markDirty();
                  }}
                  onGutterDone={fieldCommit.flush}
                  onChangeOuterGutter={(v) => dispatch(setOuterGutter(v))}
                  layoutKind={state.layout.kind}
                  onResetUniform={() => {
                    dispatch(resetToUniformGridAction());
                    history.commit();
                  }}
                />
              </ToolGroup>
              <span className="toolbar-divider" aria-hidden="true" />
              <ToolGroup label="Merge">
                <MergeControls
                  canMerge={canMerge}
                  canUnmerge={canUnmerge}
                  selectedCount={selection.selected.size}
                  onMerge={onMerge}
                  onUnmerge={onUnmerge}
                />
              </ToolGroup>
              <span className="toolbar-divider" aria-hidden="true" />
              <ToolGroup label="Annotate">
                <AnnotationToolbar
                  active={activeTool}
                  onChange={setActiveTool}
                />
              </ToolGroup>
              <span className="toolbar-divider" aria-hidden="true" />
              <ToolGroup label="Style">
                <StyleControls
                  state={state}
                  dispatch={dispatch}
                  commit={fieldCommit}
                  open={openStylePopover}
                  onOpenChange={setOpenStylePopover}
                  onScalebarCornerAll={onScalebarCornerAll}
                />
              </ToolGroup>
              <ToolGroup label="Zoom" atEnd>
                <ZoomControls
                  displayPct={zoom.displayPct}
                  isFit={zoom.isFit}
                  onFit={zoom.fit}
                  onActualSize={zoom.actualSize}
                  onZoomIn={zoom.zoomIn}
                  onZoomOut={zoom.zoomOut}
                  onSetPercent={zoom.setPercent}
                />
              </ToolGroup>
            </div>
            <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
              <FilePanel
                folders={folders}
                folderMemory={folderMemory}
                used={used.files}
                usedFolders={used.folders}
                others={others}
                currentFile={currentFile ?? null}
                files={shownFiles}
                previews={previews}
                progress={progress}
                width={panelWidth}
                onWidthChange={onPanelWidthChange}
                onAddImages={() => void onAddImagesClick()}
                onRemoveImages={removeImages}
                onOpenMenu={documentMenu.openAt}
              />
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  flex: 1,
                  minWidth: 0,
                  minHeight: 0,
                }}
              >
                <section
                  ref={scrollRef as React.RefObject<HTMLElement>}
                  onScroll={(e) => {
                    // Hiding resets the offset; don't record that.
                    if (!isActive) return;
                    scrollPosRef.current = {
                      left: e.currentTarget.scrollLeft,
                      top: e.currentTarget.scrollTop,
                    };
                  }}
                  className={[
                    "canvas-pane",
                    spaceHeld ? "space-held" : "",
                    viewport.panning ? "is-panning" : "",
                    frameTarget !== null ? "frame-mode" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  onPointerDownCapture={stopMenuPress}
                  onContextMenu={documentMenu.onContextMenu}
                  onClick={(e) => {
                    if (e.target !== e.currentTarget || e.shiftKey) return;
                    clearSelections();
                  }}
                  style={{
                    flex: 1,
                    display: "flex",
                    padding: 24,
                    overflow: "auto",
                    background: "var(--c-surface-sunken)",
                  }}
                >
                  <div
                    ref={wrapperRef}
                    style={{
                      position: "relative",
                      width: zoom.cssW,
                      height: zoom.cssH,
                      // Center the canvas with AUTO MARGINS, not flex justify/align.
                      // Two reasons: (1) flex would shrink this item's width to fit the
                      // pane when the zoomed canvas is wider than it — deforming the
                      // aspect ratio (height is explicit, width isn't). flexShrink:0
                      // stops that. (2) `justify-content:center` pushes an overflowing
                      // item's left/top edge OUTSIDE the scroll container where
                      // overflow:auto can't scroll to it; auto margins center when the
                      // content fits yet stay fully scroll-reachable when it overflows.
                      flexShrink: 0,
                      margin: "auto",
                      boxShadow: "var(--sh-md)",
                      // Frame the canvas with an OUTLINE (not border) so it doesn't
                      // consume layout space: the wrapper stays exactly cssW × cssH,
                      // keeping the canvas and the GridCells / annotation overlays
                      // (sized off the same cssW/cssH) pixel-aligned. A border here
                      // would shrink the content box and drift the overlay by 1px.
                      outline: "1px solid var(--c-border)",
                      outlineOffset: "-1px",
                    }}
                  >
                    <EditorCanvas
                      figure={figure}
                      images={dropPreview?.pictures ?? bitmaps}
                      imageStatus={imageStatus}
                      pool={imagesByIdMemo}
                      editorScale={sourceScale}
                      theme={effectiveTheme}
                      label={`Figure with ${state.panels.length} ${state.panels.length === 1 ? "panel" : "panels"}`}
                    />
                    <FigureStops
                      state={state}
                      hit={hit}
                      imageStatus={imageStatus}
                      figurePxW={FIGURE_PX_W}
                      figurePxH={FIGURE_PX_H}
                      cssW={zoom.cssW}
                      cssH={zoom.cssH}
                      selectedPanelId={focusedPanelId}
                      markedCells={selection.selected}
                      selectedAnnotationIds={selectedAnnotationIds}
                      onSelectPanel={selectPanel}
                      onMarkPanel={onPanelShiftClick}
                      onOpenPanel={onOpenPanel}
                      onRestorePanel={onHoleClick}
                      onSelectLabel={selectAnnotation}
                      onEditLabel={onEditLabel}
                    />
                    <GridCells
                      state={state}
                      figurePxW={FIGURE_PX_W}
                      figurePxH={FIGURE_PX_H}
                      cssW={zoom.cssW}
                      cssH={zoom.cssH}
                      onDrop={onDrop}
                      hoverPanelId={hoverPanelId}
                      onHoverPanelChange={setHoverPanelRaf}
                      dragSource={dragSource}
                      onDragSourceChange={setDragSource}
                      selection={selection.selected}
                      onPanelShiftClick={onPanelShiftClick}
                      panelInteraction={shownInteraction}
                      onPanelClick={onPanelSingleClick}
                      onPanelDoubleClick={onPanelDoubleClick}
                      onHoleClick={onHoleClick}
                      onPanelCropBadgeClick={openCrop}
                      onPanelScaleBadgeClick={openCalibration}
                      barsTooLong={tooLongByPanel}
                      onPanelBarBadgeClick={selectAnnotation}
                      onPanelBrowseClick={onPanelBrowseClick}
                      onTrackWeightChange={onTrackWeightChange}
                      onTrackWeightDone={history.commit}
                      onGutterClick={onGutterClick}
                    />
                    {frameTarget !== null && (
                      <FrameChrome
                        panelRect={frameTarget.panelRect}
                        figurePxW={FIGURE_PX_W}
                        figurePxH={FIGURE_PX_H}
                        cssW={zoom.cssW}
                        cssH={zoom.cssH}
                        zoomPct={frameTarget.transform.zoom * 100}
                      />
                    )}
                    {(() => {
                      // Corner resize handles belong to SELECTION (layout ops),
                      // not Frame mode (content framing).
                      const sid = selectedIdOf(panelInteraction);
                      // An armed tool places on the corners too.
                      if (sid === null || activeTool !== "select") return null;
                      const panel = state.panels.find((p) => p.id === sid);
                      if (panel === undefined || panel.hidden === true)
                        return null;
                      const rect = panelRectsByIdMemo.get(sid);
                      if (rect === undefined) return null;
                      return (
                        <SelectedPanelHandles
                          panelId={sid}
                          panelRect={rect}
                          layout={state.layout}
                          figurePxW={FIGURE_PX_W}
                          figurePxH={FIGURE_PX_H}
                          cssW={zoom.cssW}
                          cssH={zoom.cssH}
                          onCommit={history.commit}
                          onResizeFreeform={(corner, dx, dy, from) => {
                            dispatch(
                              resizePanelFreeformAction(
                                sid,
                                corner,
                                dx,
                                dy,
                                { widthPx: FIGURE_PX_W, heightPx: FIGURE_PX_H },
                                from,
                              ),
                            );
                            // history.commit() runs on pointer-up via onCommit.
                          }}
                        />
                      );
                    })()}
                    <AnnotationInteractionLayer
                      ref={annotationLayerRef}
                      activeTool={activeTool}
                      defaultSymbolStyle={defaultSymbolStyle}
                      defaultTextStyle={defaultTextStyle}
                      defaultScalebarStyle={defaultScalebarStyle}
                      onDefaultScalebarStyleChange={setDefaultScalebarStyle}
                      figure={figure}
                      panelRectsById={panelRectsByIdMemo}
                      imagesById={imagesByIdMemo}
                      cssW={zoom.cssW}
                      cssH={zoom.cssH}
                      figurePxW={FIGURE_PX_W}
                      figurePxH={FIGURE_PX_H}
                      selectedAnnotationIds={selectedAnnotationIds}
                      onSelectionChange={setSelectedAnnotationIds}
                      onEditingChange={setAnnotationEditing}
                      dispatch={dispatch}
                      onCommit={history.commit}
                      onImageDrop={onDrop}
                      onImageDragHoverChange={setHoverPanelRaf}
                      onPanelDoubleClick={onPanelDoubleClick}
                      gridHitAt={gridHit}
                      onPanelClick={onPanelSingleClick}
                      onPanelShiftClick={onPanelShiftClick}
                      onHoleClick={onHoleClick}
                      onBackgroundClick={clearSelections}
                      dividerRects={dividerRects}
                      onEditLabel={onEditLabel}
                      onToolAutoReturn={onToolAutoReturn}
                      onRequestCalibration={onRequestCalibration}
                    />
                  </div>
                </section>
                <HintBar context={hintContext} />
              </div>
              <PropertiesPanel
                state={state}
                // Pass the raw focused panel, NOT selectedImagePanel: an empty
                // (image-less) panel must reach PropertiesPanel so its Hide/Delete
                // form renders. PropertiesPanel does its own image-vs-empty routing.
                focusedPanel={focusedPanel}
                framing={focusedFraming}
                selectedAnno={selectedAnno}
                {...(selectedLetterPanelId !== undefined
                  ? { selectedLetterPanelId }
                  : {})}
                {...(selectedAnnos !== undefined ? { selectedAnnos } : {})}
                selectedLetters={
                  selectedAnnos === undefined
                    ? 0
                    : selectedAnnotationIds.size - selectedAnnos.length
                }
                onMultiBulkRemove={() =>
                  setSelectedAnnotationIds(emptySelection())
                }
                selectedAnnotationIds={selectedAnnotationIds}
                onSelectionChange={setSelectedAnnotationIds}
                activeTool={activeTool}
                defaultSymbolStyle={defaultSymbolStyle}
                onDefaultSymbolStyleChange={setDefaultSymbolStyle}
                defaultTextStyle={defaultTextStyle}
                onDefaultTextStyleChange={setDefaultTextStyle}
                defaultScalebarStyle={defaultScalebarStyle}
                onDefaultScalebarStyleChange={setDefaultScalebarStyle}
                dispatch={dispatch}
                commit={fieldCommit}
                onCalibrate={onCalibrate}
                onCrop={onCrop}
                onOpenFolder={() => void folders.pickAndOpen()}
                onAddImages={() => {
                  void onAddImagesClick();
                }}
                onEditGlobalLetterStyle={() => setOpenStylePopover("letters")}
                labelTextRef={labelTextRef}
              />
            </div>
            {documentMenu.menu !== null && (
              <DocumentMenu
                menu={documentMenu.menu}
                env={{
                  ...menuOnlyCommands,
                  state,
                  dispatch,
                  zoom,
                  onAddImages: () => void onAddImagesClick(),
                  framedPanelId: frameTarget?.panelId ?? null,
                  canFrame,
                  hasPicture: (imageId) => bitmaps.has(imageId),
                  onFrame: onPanelDoubleClick,
                  onDoneFraming: onExitFrame,
                  onCrop: openCrop,
                  onCalibrate: openCalibration,
                  onAddText: (fx, fy) =>
                    annotationLayerRef.current?.openTextAt(fx, fy),
                  onBrowse: onPanelBrowseClick,
                  mergeSelection: selection.asCoords(),
                  onMerge,
                  onUnmerge: unmerge,
                  onDeleteAnnotations: removeAnnotations,
                  onOpenStyle: setOpenStylePopover,
                  canPlaceFile: placeable.actions.canPlace,
                  onPlaceFile: placeable.actions.place,
                  filesOfMenu: placeable.actions.filesOfMenu,
                  isOtherFile: (path) =>
                    others.some((other) => samePath(other.path, path)),
                  onRemoveFiles: removeFiles,
                  onShowOnDisk: (paths) => void showOnDisk(paths),
                  onCloseFolder: folders.close,
                }}
                onClose={closeMenu}
                onSettle={settleEdits}
              />
            )}
            {calibratingItem !== undefined &&
              calibratingBitmap !== undefined && (
                <CalibrationModal
                  bitmap={calibratingBitmap}
                  image={calibratingItem}
                  onClose={() => {
                    setCalibratingImageId(null);
                    // Cancelled (or after success) — drop any pending scale-bar
                    // placement so a later unrelated calibration won't place a bar.
                    setPendingScalebar(null);
                  }}
                  onCalibrated={onScalebarCalibrated}
                  dispatch={dispatch}
                />
              )}
            {(() => {
              if (croppingPanelId === null) return null;
              const cp = state.panels.find((p) => p.id === croppingPanelId);
              if (
                cp === undefined ||
                cp.transform === undefined ||
                croppingBitmap === undefined
              ) {
                return null;
              }
              const rect = panelRectsByIdMemo.get(cp.id);
              const item = state.pool.find(({ id }) => id === cp.imageId);
              if (rect === undefined || item === undefined) return null;
              const { id: panelId, transform } = cp;
              return (
                <CropImageModal
                  panelId={panelId}
                  bitmap={croppingBitmap}
                  image={item}
                  transform={transform}
                  panel={rect}
                  gutterColor={state.gutterColor}
                  transformWith={(crop) =>
                    figureReducer(
                      state,
                      setPanelCrop(panelId, crop),
                    ).panels.find(({ id }) => id === panelId)?.transform ??
                    transform
                  }
                  onClose={() => setCroppingPanelId(null)}
                  dispatch={dispatch}
                />
              );
            })()}
            {missingImages.length > 0 && (
              <RelinkModal
                missing={missingImages}
                onClose={() => {
                  beforeLocatingRef.current.clear();
                  setMissingImages([]);
                }}
                onLocated={onLocated}
              />
            )}
          </div>
        </InteractionProvider>
      </openFields.Provider>
    </DocumentActiveContext.Provider>
  );
});

function ToolGroup({
  label,
  children,
  atEnd = false,
}: {
  label: string;
  children: React.ReactNode;
  /** Pin this group to the ribbon's trailing edge. */
  atEnd?: boolean;
}): JSX.Element {
  return (
    <div className={`tool-group${atEnd ? " tool-group-end" : ""}`}>
      <span className="tool-group-label">{label}</span>
      <div className="tool-group-body">{children}</div>
    </div>
  );
}
