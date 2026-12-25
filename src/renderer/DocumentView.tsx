import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { ChangedOriginal, MenuEvent } from "../preload/api";
import { EditorCanvas } from "./components/Canvas/EditorCanvas";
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
import { DocumentMenu } from "./components/ContextMenu/DocumentMenu";
import { menuCommands } from "./components/ContextMenu/menu-commands";
import {
  AnnotationInteractionLayer,
  type AnnotationLayerHandle,
} from "./components/Annotations/AnnotationInteractionLayer";
import { newScaleBar } from "./components/Annotations/new-annotation";
import { CalibrationModal } from "./components/Annotations/CalibrationModal";
import { RelinkModal } from "./components/Modals/RelinkModal";
import { CropImageModal } from "./components/Modals/CropImageModal";
import { FilePanel } from "./components/FileTree/FilePanel";
import { Tray } from "./components/Sidebar/Tray";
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
  selectedIdOf,
} from "./model/panel-interaction";
import { sameFolders, type FolderSet } from "./model/folders";
import { firstEmptyPanel } from "./model/panels";
import { usedFiles } from "./model/used-files";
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
  importImages,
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
  placeIntoPanel,
  restorePanelAt,
  setTrackWeightAction,
  resizePanelFreeformAction,
  resetToUniformGridAction,
  relinkPoolImage,
  removeFromPool,
  resetToState,
  addAnnotation,
  unplacePanel,
} from "./model/figure-actions";
import type { Corner } from "./model/global-style";
import { useHistoryReducer } from "./state/use-history-reducer";
import { isDirty } from "./state/dirty";
import { projectStateFrom } from "./state/load-project";
import { emptySelection, singleSelectedId } from "./state/anno-selection";
import type { ImagePoolItem } from "./model/pool";
import { deriveFigure } from "./model/figure-derivations";
import { gridHitAt, type HitFigure } from "./interaction/figure-hit";
import type { CanvasSelection } from "./interaction/menu-target";
import { computePanelRects, type PanelRect } from "./render/coords";
import {
  DEFAULT_EXPORT_SETTINGS,
  type ExportSettings,
} from "./export/export-options";
import { changedOnDisk, CHECK_NEW_SIZE } from "./image/changed-on-disk";
import { importNotices, oneMessage, poolItemsFrom } from "./image/picked-files";
import type { PreviewStore } from "./image/preview-store";
import { dispatchDrop } from "./dnd/dispatch-drop";
import { canMergeSelection } from "./model/merge";
import { useDocumentFolders } from "./hooks/useDocumentFolders";
import type { FolderMemory } from "./folders/useFolderMemory";
import { stopMenuPress, useDocumentMenu } from "./hooks/useDocumentMenu";
import { useMergeSelection } from "./hooks/useMergeSelection";
import { useDropPreview } from "./hooks/useDropPreview";
import { useFieldCommit } from "./hooks/useFieldCommit";
import { useFileDrops } from "./hooks/useFileDrops";
import { useFilePlacement } from "./hooks/useFilePlacement";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
import { routeDocumentMenuEvent } from "./hooks/useMenuEvents";
import { useFigureExport } from "./hooks/useFigureExport";
import { usePlaceableFiles } from "./hooks/usePlaceableFiles";
import { useWorkingCopies } from "./hooks/useWorkingCopies";
import { foldersFrom, toMosaicFile } from "./model/serialize";
import { APP_VERSION } from "./app-version";
import type { Toast } from "./hooks/useToasts";
import { useCanvasZoom } from "./hooks/useCanvasZoom";
import { useRafHover } from "./hooks/useRafHover";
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
import { tabTitle } from "./tabs/tab-model";
import type {
  DocumentHandle,
  DocumentMeta,
  LoadedProject,
} from "./tabs/useTabs";

const CANVAS_BG = "#FFFFFF";
const FIGURE_PX_W = 800;
const FIGURE_PX_H = 600;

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
}: DocumentViewProps): JSX.Element {
  const [state, dispatch, history] = useHistoryReducer(initialFigureState());
  const {
    bitmaps,
    status: imageStatus,
    stamps,
    progress,
    reload: reloadPictures,
  } = useWorkingCopies(state.pool);
  const folders = useDocumentFolders({
    api: window.api,
    initial: initialFolders,
    isActive,
    pushToast,
    onOpened: folderMemory.noteOpened,
  });
  // Also in a background tab. A layout effect, so that the reducer knows them
  // before the user can place anything.
  const { setOpenFolders } = history;
  const openFolders = folders.folders.open;
  useLayoutEffect(
    () => setOpenFolders(openFolders),
    [setOpenFolders, openFolders],
  );
  const { noteOpenSet } = folderMemory;
  useEffect(() => {
    if (isActive) noteOpenSet(folders.folders);
  }, [isActive, noteOpenSet, folders.folders]);
  const used = useMemo(
    () => usedFiles({ pool: state.pool, panels: state.panels }),
    [state.pool, state.panels],
  );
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
  // Space = hand tool (viewport pan override). Owned here, provided to
  // deep handlers via InteractionProvider.
  const spaceHeld = useSpaceHeldState(isActive);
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
  const [pendingScalebarPanelId, setPendingScalebarPanelId] = useState<
    string | null
  >(null);
  const [croppingPanelId, setCroppingPanelId] = useState<string | null>(null);
  const [annotationEditing, setAnnotationEditing] = useState<boolean>(false);
  // Click-to-place: the unplaced tray image armed for placement. Session-only
  // UI state — never promoted into FigureState (mirrors PanelInteraction).
  const [selectedThumbId, setSelectedThumbId] = useState<string | null>(null);
  // Once it is gone or placed, by whatever way, the next click on an empty
  // panel would place nothing.
  if (
    selectedThumbId !== null &&
    (!state.pool.some((image) => image.id === selectedThumbId) ||
      state.panels.some((p) => p.imageId === selectedThumbId))
  ) {
    setSelectedThumbId(null);
  }
  const { place } = useFilePlacement({
    api: window.api,
    commit: history.commit,
    dispatch,
    pushToast,
  });
  const treeRows = folders.rows;
  const {
    placeable,
    dragged: draggedFile,
    hasSelection: hasSelectedFiles,
    clearSelection: clearSelectedFiles,
    placeSelected: placeSelectedFiles,
  } = usePlaceableFiles({
    files: useMemo(
      () => treeRows.filter((row) => row.kind === "file"),
      [treeRows],
    ),
    previews,
    place,
    onSelect: () => setSelectedThumbId(null),
    onDragEnd: () => setHoverPanelRaf(null),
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
  // Sized from PLACED images only — an image sitting in the tray must not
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
    scrollRef: scrollRef as React.RefObject<HTMLElement>,
    sourceScale,
    modelW: FIGURE_PX_W,
    modelH: FIGURE_PX_H,
  });

  // Unsaved-changes tracking. `cleanState` marks the last clean point (tab
  // creation / save / load); the document is dirty when the live state is a
  // different reference. See state/dirty.ts for why reference identity is the
  // right signal. It is state, not a ref, so a save that changes nothing
  // else still re-renders the dirty dot away.
  const [cleanState, setCleanState] = useState<FigureState>(state);
  // Load dispatches a reducer action, so the clean state lands on the *next*
  // render — `state` in this closure is still stale. This flag defers the
  // clean-marking to the effect below, which runs after that render settles.
  const markCleanNextRef = useRef(false);
  // Those in the file. A figure without a file has nothing to save them in.
  const [savedFolders, setSavedFolders] = useState<readonly string[]>([]);
  const dirty =
    isDirty(state, cleanState) ||
    (projectPath !== null && !sameFolders(openFolders, savedFolders));
  // "Untouched" (no path, never edited) lets Open load into this tab.
  const createdStateRef = useRef(state);
  const untouched =
    initialLoad === null &&
    projectPath === null &&
    state === createdStateRef.current;
  const docName = tabTitle({ untitledN, path: projectPath });
  useEffect(() => {
    // A project opened into a new tab loads while the tab mounts, and
    // StrictMode then runs this once more before the loaded state renders.
    if (!markCleanNextRef.current || state === createdStateRef.current) return;
    markCleanNextRef.current = false;
    setCleanState(state);
  }, [state]);
  useEffect(() => {
    onMetaChange(tabId, { path: projectPath, dirty, untouched });
  }, [onMetaChange, tabId, projectPath, dirty, untouched]);

  const selection = useMergeSelection();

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
    () =>
      deriveFigure(shownState, {
        canvas: {
          widthPx: FIGURE_PX_W,
          heightPx: FIGURE_PX_H,
          background: CANVAS_BG,
        },
      }),
    [shownState],
  );

  const placedIds = useMemo(
    () =>
      new Set(
        state.panels
          .map((p) => p.imageId)
          .filter((x): x is string => x !== undefined),
      ),
    [state.panels],
  );

  // Shared by the tray button and the empty-panel browse zone. `startPanelId`
  // is undefined for the tray button (pool-only import).
  const importFromPicker = useCallback(
    async (startPanelId?: string): Promise<boolean> => {
      let result;
      try {
        result = await window.api.openImages();
      } catch (err) {
        pushToast({
          kind: "error",
          message: err instanceof Error ? err.message : String(err),
        });
        return false;
      }
      if (result.canceled) return false;

      const items = poolItemsFrom(result.files, stateRef.current.pool);
      if (items.length > 0) {
        dispatch(importImages(items, startPanelId));
      }
      for (const notice of importNotices(result)) pushToast(notice);
      return items.length > 0;
    },
    [dispatch, pushToast],
  );

  const onAddImagesClick = useCallback(async (): Promise<void> => {
    await importFromPicker();
  }, [importFromPicker]);

  const onRemoveImage = useCallback(
    (imageId: string): void => {
      dispatch(removeFromPool([imageId]));
    },
    [dispatch],
  );

  const onDrop = useCallback(
    (ev: DropEvent): void => {
      // Drops can arrive via GridCells per-panel handlers OR via the
      // annotation layer's passthrough (zIndex: 3 sits above the grid).
      // Either way, clear preview state so the ghost layer disappears. Drain
      // the coalescing frame first so a queued hover update can't fire after
      // this clear and resurrect the stale preview.
      setHoverPanelRaf.flushNow();
      setHoverPanelId(null);
      setDragSource(null);
      const action = dispatchDrop(stateRef.current, ev);
      if (action !== null) dispatch(action);
    },
    [dispatch, setHoverPanelRaf],
  );

  const onMerge = useCallback(() => {
    const cells = selection.asCoords();
    const { panels } = stateRef.current;
    if (!canMergeSelection(panels, cells).ok) return;
    dispatch(mergeCells(cells));
    selection.clear();
    // The merged panel is a new one. Undo would bring an old one back selected.
    setPanelInteraction((pi) => {
      const focused = panels.find((p) => p.id === focusedIdOf(pi));
      return focused !== undefined &&
        selection.isSelected(focused.row, focused.col)
        ? null
        : pi;
    });
  }, [selection, dispatch]);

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

  // Click-to-place: arm/toggle an unplaced tray image. Clicking the armed
  // image again disarms it.
  const onSelectThumb = useCallback(
    (imageId: string) => {
      setSelectedThumbId((prev) => (prev === imageId ? null : imageId));
      clearSelectedFiles();
    },
    [clearSelectedFiles],
  );

  // Place `imageId` into the first empty (image-less, visible) panel. Used by
  // Enter-on-thumbnail; no-op when the figure is full.
  const onPlaceIntoFirstEmpty = useCallback(
    (imageId: string) => {
      const target = firstEmptyPanel(stateRef.current.panels);
      if (target === undefined) return;
      dispatch(placeIntoPanel(imageId, target.id));
      setSelectedThumbId(null);
    },
    [dispatch],
  );

  const onPanelSingleClick = useCallback(
    (panelId: string) => {
      const panel = stateRef.current.panels.find((p) => p.id === panelId);
      const isEmpty =
        panel !== undefined &&
        panel.imageId === undefined &&
        panel.hidden !== true;
      // Click-to-place: if files are selected or an unplaced image is armed and
      // this panel is empty, place them here (same action as a drop).
      if (isEmpty && placeSelectedFiles(panelId)) {
        setPanelInteraction({ mode: "selected", panelId });
        return;
      }
      if (isEmpty && selectedThumbId !== null) {
        dispatch(placeIntoPanel(selectedThumbId, panelId));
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
    [panelInteraction, selectedThumbId, placeSelectedFiles, dispatch],
  );

  // Click on an empty panel's browse zone. Selected files and an armed tray
  // thumbnail win: the user has already said "place THIS", so popping an OS
  // dialog would contradict them.
  const onPanelBrowseClick = useCallback(
    (panelId: string): void => {
      const panel = stateRef.current.panels.find((p) => p.id === panelId);
      if (panel === undefined || panel.imageId !== undefined) return;
      if (panel.hidden === true) return;

      if (placeSelectedFiles(panelId)) {
        setPanelInteraction({ mode: "selected", panelId });
        return;
      }
      if (selectedThumbId !== null) {
        dispatch(placeIntoPanel(selectedThumbId, panelId));
        setPanelInteraction({ mode: "selected", panelId });
        return;
      }

      void importFromPicker(panelId).then((placed) => {
        if (placed) setPanelInteraction({ mode: "selected", panelId });
      });
    },
    [dispatch, importFromPicker, placeSelectedFiles, selectedThumbId],
  );

  // Stretch fit has no framing degrees of freedom (the image always fills the
  // panel). The same without a picture: if it never came, the panel would be
  // stuck editing.
  const canFrame = useCallback(
    (panelId: string): boolean => {
      const panel = stateRef.current.panels.find((p) => p.id === panelId);
      return (
        panel?.imageId !== undefined &&
        panel.transform?.fit !== "stretch" &&
        bitmaps.has(panel.imageId)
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

  const gridHit = useCallback(
    (fx: number, fy: number) =>
      gridHitAt(stateRef.current, FIGURE_PX_W, FIGURE_PX_H, fx, fy),
    [],
  );

  // The annotation layer covers empty panels, so their Shift-click comes from
  // there. A merged panel can't be merged again, and merging a hidden one would
  // show it.
  const toggleCell = selection.toggle;
  const onPanelShiftClick = useCallback(
    (panelId: string) => {
      const panel = stateRef.current.panels.find((p) => p.id === panelId);
      if (panel === undefined || panel.hidden === true) return;
      if (panel.rowSpan === 1 && panel.colSpan === 1) {
        toggleCell(panel.row, panel.col);
      }
    },
    [toggleCell],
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

  // "Corner (all bars)" also points the Scale tool's picker at that corner,
  // so the next bar placed lands with the others (design D6).
  const onScalebarCornerAll = useCallback(
    (cornerOverride: Corner) =>
      setDefaultScalebarStyle((prev) => ({ ...prev, cornerOverride })),
    [],
  );

  // Placement tools are one-shot: the annotation layer returns to Select
  // after a stamp commits. Stable so the memoized layer isn't re-rendered by
  // a fresh inline closure on every parent render.
  const onToolAutoReturn = useCallback(() => setActiveTool("select"), []);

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
        selectedThumbId !== null ||
        hasSelectedFiles(),
    });
    if (intent === "disarm-tool") {
      setActiveTool("select");
      return;
    }
    if (intent === "clear-selections") {
      selection.clear();
      setPanelInteraction(null);
      setSelectedAnnotationIds(emptySelection());
      setSelectedThumbId(null);
      clearSelectedFiles();
    }
  }, [
    activeTool,
    panelInteraction,
    selectedAnnotationIds,
    selection,
    selectedThumbId,
    hasSelectedFiles,
    clearSelectedFiles,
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
    removeAnnotations([...selectedAnnotationIds]);
    return true;
  }, [selectedAnnotationIds, annotationEditing, removeAnnotations]);

  // Delete/Backspace with a placed panel focused (and no annotation
  // selected): return the image to the tray. The panel stays selected —
  // now empty — so the user can immediately drop a replacement.
  const onUnplacePanel = useCallback(() => {
    if (focusedPanelId === null) return;
    const panel = stateRef.current.panels.find((p) => p.id === focusedPanelId);
    if (panel === undefined || panel.imageId === undefined) return;
    dispatch(unplacePanel(focusedPanelId));
    history.commit();
    setPanelInteraction({ mode: "selected", panelId: focusedPanelId });
  }, [focusedPanelId, dispatch, history]);

  useKeyboardShortcuts(
    {
      onMerge,
      onUnmerge,
      onEscape,
      onRotate90,
      onFlipH,
      onFlipV,
      onResetTransform,
      onDeleteAnnotation,
      onUnplacePanel,
      onEnterFrame,
      onUndo: history.undo,
      onRedo: history.redo,
    },
    isActive,
  );

  const canMerge = useMemo(() => {
    const check = canMergeSelection(state.panels, selection.asCoords());
    return check.ok;
  }, [state.panels, selection]);

  const canUnmerge =
    focusedPanel !== undefined &&
    (focusedPanel.rowSpan > 1 || focusedPanel.colSpan > 1);

  // Compute panel rects once (used by the focused-panel rect AND the
  // annotation interaction layer's hit/click routing).
  const panelRectsByIdMemo = useMemo<Map<string, PanelRect>>(() => {
    const rects = computePanelRects(figure);
    const map = new Map<string, PanelRect>();
    for (let i = 0; i < figure.panels.length; i++) {
      const p = figure.panels[i];
      const r = rects[i];
      if (p?.panelId !== undefined && r !== undefined) {
        map.set(p.panelId, r);
      }
    }
    return map;
  }, [figure]);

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
      for (const { imageId, header } of changed) {
        const item = stateRef.current.pool.find((p) => p.id === imageId);
        if (item === undefined || header === null) continue;
        const { width, height, bitDepth } = header;
        const { filePath, filename, mime } = item;
        dispatch(
          relinkPoolImage(imageId, {
            filePath,
            filename,
            mime,
            width,
            height,
            bitDepth,
          }),
        );
      }
      reloadPictures(changed.map((c) => c.imageId));
    },
    [dispatch, reloadPictures],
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

  // When the framed panel loses its framing degrees of freedom — switching its
  // fit to Stretch is the only way today — Frame mode must not just disappear
  // visually (frameTarget already goes null): the interaction has to drop from
  // `editing` back to `selected`. Otherwise the panel is stuck editing with no
  // frame chrome, single-click no-ops on it, and it can't be re-selected or
  // re-framed. Keyed off the editing panel's own fit (not frameTarget, which
  // also nulls transiently during image decode — that must NOT demote).
  const editingPanelFit = useMemo(() => {
    const id = editingIdOf(panelInteraction);
    if (id === null) return undefined;
    const panel = state.panels.find((p) => p.id === id);
    if (panel === undefined || panel.imageId === undefined) return undefined;
    return panel.transform?.fit;
  }, [panelInteraction, state.panels]);
  useEffect(() => {
    const isFramable =
      editingPanelFit !== undefined && editingPanelFit !== "stretch";
    setPanelInteraction((pi) => demoteEditingIfUnframable(pi, isFramable));
  }, [editingPanelFit]);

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
    spaceHeld,
    toolArmed: activeTool !== "select",
    figurePxW: FIGURE_PX_W,
    figurePxH: FIGURE_PX_H,
    cssW: zoom.cssW,
    cssH: zoom.cssH,
    dispatch,
    onCommit: history.commit,
    onExit: onExitFrame,
    enabled: isActive,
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
  const { commit: commitHistory } = history;
  /** Ends what is being edited, and gives the state without open edits. */
  const settleEdits = useCallback((): FigureState => {
    flushFieldCommit();
    return commitHistory();
  }, [flushFieldCommit, commitHistory]);
  const hit: HitFigure = {
    figure,
    panelRectsById: panelRectsByIdMemo,
    imagesById: imagesByIdMemo,
  };
  const fileDrops = useFileDrops({
    scrollRef: scrollRef as React.RefObject<HTMLElement>,
    wrapperRef: wrapperRef as React.RefObject<HTMLElement>,
    figurePxPerCssPx: FIGURE_PX_W / zoom.cssW,
    hit,
    setHoverPanel: setHoverPanelRaf,
    onDropFiles: (paths, panelId) => {
      clearSelectedFiles();
      void place(paths, panelId);
    },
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
      setSelectedThumbId(null);
      clearSelectedFiles();
    },
    onBeforeOpen: () => {
      settleEdits();
      setActiveTool("select");
      setOpenStylePopover(null);
    },
    keysEnabled:
      isActive &&
      calibratingImageId === null &&
      croppingPanelId === null &&
      missingImages.length === 0,
  });
  const closeMenu = documentMenu.close;

  // Hint bar context — a pure projection of the interaction state.
  const hintContext: HintContext = {
    spaceHeld,
    frameMode: frameTarget !== null,
    toolArmed: activeTool !== "select",
    selection:
      focusedPanel === undefined
        ? "none"
        : focusedPanel.imageId !== undefined
          ? "placed-panel"
          : "empty-panel",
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
    (imageId: string, panelId: string) => {
      if (!requirePicture(imageId)) return;
      setPendingScalebarPanelId(panelId);
      setCalibratingImageId(imageId);
    },
    [requirePicture],
  );

  const addScaleBar = useCallback(
    (panelId: string) => {
      const panel = stateRef.current.panels.find((p) => p.id === panelId);
      if (panel?.imageId === undefined) return;
      dispatch(
        addAnnotation(
          newScaleBar(panelId, panel.imageId, defaultScalebarStyle),
        ),
      );
      history.commit();
    },
    [defaultScalebarStyle, dispatch, history],
  );

  // Calibration succeeded — if it was opened to add a scale bar, place the
  // bar the user originally asked for into the stashed panel.
  const onScalebarCalibrated = useCallback(() => {
    if (pendingScalebarPanelId === null) return;
    setPendingScalebarPanelId(null);
    addScaleBar(pendingScalebarPanelId);
  }, [pendingScalebarPanelId, addScaleBar]);

  const menuOnlyCommands = menuCommands({
    state,
    dispatch,
    hit,
    symbolStyle: defaultSymbolStyle,
    wrapperRef,
    setPanelInteraction,
    selectAnnotations: setSelectedAnnotationIds,
    clearCells: selection.clear,
    addScaleBar,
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
  const saveTo = useCallback(
    async (asNew: boolean): Promise<boolean> => {
      // The caret can still be in a field: ⌘S doesn't take it away, nor does
      // the dialog that asks for a path or about unsaved changes.
      const written = settleEdits();
      const file = toMosaicFile({
        state: written,
        canvas: {
          widthPx: FIGURE_PX_W,
          heightPx: FIGURE_PX_H,
          background: CANVAS_BG,
        },
        appVersion: APP_VERSION,
        folders: folders.folders,
      });
      const r = await window.api.saveProject({
        file,
        defaultName:
          projectPath !== null ? basename(projectPath) : `${docName}.mosaic`,
        ...(projectPath !== null && !asNew ? { filePath: projectPath } : {}),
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
      setProjectPath(r.filePath);
      // Not the state of now: the user can have gone on during the write.
      setCleanState(written);
      setSavedFolders(folders.folders.open);
      pushToast({ kind: "success", message: "Project saved" });
      return true;
    },
    [settleEdits, projectPath, docName, folders.folders, pushToast],
  );
  const onSaveProject = useCallback(() => saveTo(false), [saveTo]);

  // New and Open never replace a document (design D13): the shell opens a
  // tab, or hands an untouched tab the project it picked.
  const { replaceAll: replaceFolders } = folders;
  const applyLoaded = useCallback(
    (r: LoadedProject): void => {
      const project = projectStateFrom(r);
      const saved = foldersFrom(r.folders);
      closeMenu();
      dispatch(resetToState(project.state));
      // Not only by the effect, one render later: what this takes out of the
      // project would then be an unsaved change.
      setOpenFolders(saved.open);
      replaceFolders(saved);
      setSavedFolders(saved.open);
      setPanelInteraction(null);
      zoom.setView({ zoom: 1, mode: "fit" });
      setProjectPath(r.filePath);
      setMissingImages(r.missing);
      // The loaded project is the new clean baseline (RESET_TO_STATE lands next
      // render, so defer the clean-mark).
      markCleanNextRef.current = true;
      if (project.changedSize.length > 0) {
        pushToast({
          kind: "info",
          message: oneMessage(
            project.changedSize.map(
              (name) => `${changedOnDisk(name)}. ${CHECK_NEW_SIZE}`,
            ),
          ),
        });
      }
      pushToast({
        kind: "success",
        message: `Loaded ${basename(r.filePath)}`,
      });
    },
    [dispatch, setOpenFolders, replaceFolders, pushToast, zoom, closeMenu],
  );

  const onSaveAs = useCallback(async () => {
    await saveTo(true);
  }, [saveTo]);

  // The shell routes document-level menu events to the active tab's handle.
  const onMenuEvent = (ev: MenuEvent): void =>
    routeDocumentMenuEvent(ev, {
      onOpenFolder: () => void folders.pickAndOpen(),
      onSave: onSaveProject,
      onSaveAs,
      onExportPng: () => void figureExport.run("png"),
      onExportJpeg: () => void figureExport.run("jpeg"),
      onExportTiff: () => void figureExport.run("tiff"),
      onExportPdf: () => void figureExport.run("pdf"),
      onUndo: history.undo,
      onRedo: history.redo,
      // ⌘+/⌘−/⌘0/⌘1 live ONLY on the View menu (single-bound; the menu
      // accelerator consumes the keystroke and arrives here as an event).
      onZoomIn: zoom.zoomIn,
      onZoomOut: zoom.zoomOut,
      onZoomFit: zoom.fit,
      onZoomActual: zoom.actualSize,
    });
  // The handle the shell holds is registered once; it reads the latest
  // closures through this ref.
  const latest = useRef({ onMenuEvent, onSaveProject, applyLoaded, folders });
  latest.current = { onMenuEvent, onSaveProject, applyLoaded, folders };
  useEffect(() => {
    onRegister(tabId, {
      handleMenuEvent: (ev) => latest.current.onMenuEvent(ev),
      save: () => latest.current.onSaveProject(),
      applyLoaded: (r) => latest.current.applyLoaded(r),
      folders: () => latest.current.folders.folders,
      openFolder: (folder) => latest.current.folders.open(folder),
    });
    return () => onRegister(tabId, null);
  }, [onRegister, tabId]);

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

  // Undo can take the picture from under an open window. The window closes for
  // good: left set, its id would open it again once the picture is back.
  useEffect(() => {
    if (calibratingBitmap !== undefined) return;
    setCalibratingImageId(null);
    setPendingScalebarPanelId(null);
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
        onClick={history.undo}
        disabled={!history.canUndo}
        data-testid="undo-btn"
        title={`Undo (${GLYPHS.chord(GLYPHS.mod, "Z")})`}
        aria-label="Undo"
      >
        ↶ Undo
      </button>
      <button
        type="button"
        className="btn btn-icon"
        onClick={history.redo}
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
              onExport={figureExport.run}
              onCancel={figureExport.cancel}
            />,
            barRight,
          )}
        <div
          className="document-view"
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
                onChangeRows={(rows) => dispatch(resizeGrid(rows, state.cols))}
                onChangeCols={(cols) => dispatch(resizeGrid(state.rows, cols))}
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
              <AnnotationToolbar active={activeTool} onChange={setActiveTool} />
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
              used={used}
              currentFile={currentFile ?? null}
              files={placeable}
              previews={previews}
              width={panelWidth}
              onWidthChange={onPanelWidthChange}
            >
              <Tray
                pool={state.pool}
                bitmaps={bitmaps}
                placedIds={placedIds}
                status={imageStatus}
                progress={progress}
                onAddImagesClick={() => {
                  void onAddImagesClick();
                }}
                onDragSourceChange={setDragSource}
                onRemoveImage={onRemoveImage}
                selectedThumbId={selectedThumbId}
                onSelectThumb={onSelectThumb}
                onPlaceIntoFirstEmpty={onPlaceIntoFirstEmpty}
                onImageContextMenu={(imageId, x, y) =>
                  documentMenu.openAt({ kind: "tray-image", imageId }, x, y)
                }
              />
            </FilePanel>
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
                  if (e.target === e.currentTarget) {
                    setPanelInteraction(null);
                    setSelectedThumbId(null);
                    clearSelectedFiles();
                  }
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
                    onCellShiftClick={selection.toggle}
                    panelInteraction={panelInteraction}
                    onPanelClick={onPanelSingleClick}
                    onPanelDoubleClick={onPanelDoubleClick}
                    onHoleClick={onHoleClick}
                    onPanelCropBadgeClick={openCrop}
                    onPanelBrowseClick={onPanelBrowseClick}
                    onTrackWeightChange={onTrackWeightChange}
                    onTrackWeightDone={history.commit}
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
                    if (sid === null) return null;
                    const panel = state.panels.find((p) => p.id === sid);
                    if (panel === undefined || panel.hidden === true)
                      return null;
                    const rect = panelRectsByIdMemo.get(sid);
                    if (rect === undefined) return null;
                    return (
                      <SelectedPanelHandles
                        panelRect={rect}
                        figurePxW={FIGURE_PX_W}
                        figurePxH={FIGURE_PX_H}
                        cssW={zoom.cssW}
                        cssH={zoom.cssH}
                        onCommit={history.commit}
                        onResizeFreeform={(corner, dx, dy) => {
                          dispatch(
                            resizePanelFreeformAction(sid, corner, dx, dy, {
                              widthPx: FIGURE_PX_W,
                              heightPx: FIGURE_PX_H,
                            }),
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
                    onTrayDrop={onDrop}
                    onTrayDragHoverChange={setHoverPanelRaf}
                    onPanelDoubleClick={onPanelDoubleClick}
                    gridHitAt={gridHit}
                    onPanelClick={onPanelSingleClick}
                    onPanelShiftClick={onPanelShiftClick}
                    onHoleClick={onHoleClick}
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
              selectedAnno={selectedAnno}
              {...(selectedLetterPanelId !== undefined
                ? { selectedLetterPanelId }
                : {})}
              {...(selectedAnnos !== undefined ? { selectedAnnos } : {})}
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
                onPlaceIntoFirstEmpty,
                onRemoveImage,
              }}
              onClose={closeMenu}
              onSettle={settleEdits}
            />
          )}
          {calibratingItem !== undefined && calibratingBitmap !== undefined && (
            <CalibrationModal
              bitmap={calibratingBitmap}
              imageId={calibratingItem.id}
              imageWidth={calibratingItem.width}
              onClose={() => {
                setCalibratingImageId(null);
                // Cancelled (or after success) — drop any pending scale-bar
                // placement so a later unrelated calibration won't place a bar.
                setPendingScalebarPanelId(null);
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
            const aspect =
              rect !== undefined && rect.h > 0 ? rect.w / rect.h : 1;
            return (
              <CropImageModal
                panelId={cp.id}
                bitmap={croppingBitmap}
                initialCrop={cp.transform.crop}
                transform={cp.transform}
                panelAspect={aspect}
                onClose={() => setCroppingPanelId(null)}
                dispatch={dispatch}
              />
            );
          })()}
          {missingImages.length > 0 && (
            <RelinkModal
              missing={missingImages}
              onClose={() => setMissingImages([])}
              onRelinked={(resolutions, stillMissing) => {
                // A new path loads by itself once the pool has it, and asking
                // here would still load the old one. Under the same path only
                // the file came back, which the pool can't show.
                const { pool } = stateRef.current;
                const samePath = resolutions.filter((r) =>
                  pool.some(
                    (p) =>
                      p.id === r.imageId && p.filePath === r.patch.filePath,
                  ),
                );
                // Persist the new path/dims/mime into FigureState so the next save
                // records the relinked location instead of the stale broken path.
                for (const r of resolutions) {
                  dispatch(relinkPoolImage(r.imageId, r.patch));
                }
                reloadPictures(samePath.map((r) => r.imageId));
                setMissingImages(stillMissing);
              }}
            />
          )}
        </div>
      </InteractionProvider>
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
