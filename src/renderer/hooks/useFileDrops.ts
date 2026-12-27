import {
  useRef,
  type DragEvent,
  type DragEventHandler,
  type PointerEventHandler,
  type RefObject,
} from "react";
import {
  DRAG_MIME,
  dragKindOf,
  FILES_MIME,
  parseFiles,
} from "../dnd/drag-payload";
import { panelAt, type HitFigure } from "../interaction/figure-hit";
import { figurePoint } from "./useDocumentMenu";
import type { RafHoverSetter } from "./useRafHover";

export interface FileDropsDeps {
  /** Not behind an open window. */
  enabled: boolean;
  scrollRef: RefObject<HTMLElement>;
  wrapperRef: RefObject<HTMLElement>;
  figurePxPerCssPx: number;
  hit: HitFigure;
  /** The panel that a file is dragged over. */
  setHoverPanel: RafHoverSetter;
  onDropFiles: (paths: readonly string[], panelId: string) => void;
  /** Files and folders. Without a panel they were dropped elsewhere. */
  onDropFromSystem: (files: readonly File[], panelId: string | null) => void;
}

export interface FileDropHandlers {
  onDragEnter: DragEventHandler<HTMLElement>;
  onDragOver: DragEventHandler<HTMLElement>;
  onDragLeave: DragEventHandler<HTMLElement>;
  onDrop: DragEventHandler<HTMLElement>;
  onPointerMoveCapture: PointerEventHandler<HTMLElement>;
}

/**
 * Drops of files, for the document's root element. It finds the panel by the
 * pointer's place, so that nothing that lies over a panel, such as a handle or
 * a text, needs a handler of its own. A text field is no exception: left to the
 * browser, it opens the file (file tree, design D19).
 */
export function useFileDrops(deps: FileDropsDeps): FileDropHandlers {
  const { enabled, scrollRef, hit, setHoverPanel } = deps;
  const isSystemDragOver = useRef(false);

  function panelUnder(e: DragEvent): string | null {
    if (!enabled) return null;
    // The rest of the canvas lies under the toolbar and the side panels.
    const isInPane =
      e.target instanceof Node && scrollRef.current?.contains(e.target);
    if (isInPane !== true) return null;
    const { fx, fy } = figurePoint(deps, e.clientX, e.clientY);
    return panelAt(hit.panelRectsById, fx, fy);
  }

  // The panels take an image of the figure themselves, but nothing else hears of
  // it once it is beside them. At once, and with the `dragenter`, because a
  // disabled button gets no events: this can be the last one.
  function leavePanels(e: DragEvent): void {
    const isImage = e.dataTransfer.types.includes(DRAG_MIME);
    if (isImage && panelUnder(e) === null) setHoverPanel.clear();
  }

  return {
    onDragEnter: leavePanels,
    onDragOver: (e) => {
      leavePanels(e);
      const kind = dragKindOf(e.dataTransfer.types);
      if (kind === null) return;
      e.preventDefault();
      isSystemDragOver.current = kind === "system";
      const panelId = panelUnder(e);
      // The left panel has the tree's files already.
      const isWelcome = kind === "system" ? enabled : panelId !== null;
      e.dataTransfer.dropEffect = isWelcome ? "copy" : "none";
      setHoverPanel(panelId);
    },
    onDragLeave: (e) => {
      const { types } = e.dataTransfer;
      if (dragKindOf(types) === null && !types.includes(DRAG_MIME)) return;
      const to = e.relatedTarget;
      const isInside = to instanceof Node && e.currentTarget.contains(to);
      if (!isInside) setHoverPanel.clear();
    },
    onDrop: (e) => {
      const kind = dragKindOf(e.dataTransfer.types);
      if (kind === null) return;
      e.preventDefault();
      setHoverPanel.clear();
      const panelId = panelUnder(e);
      if (kind === "system") {
        // The list is empty again right after the event.
        const files = Array.from(e.dataTransfer.files);
        if (enabled) deps.onDropFromSystem(files, panelId);
        return;
      }
      const paths = parseFiles(e.dataTransfer.getData(FILES_MIME));
      if (paths !== null && panelId !== null) deps.onDropFiles(paths, panelId);
    },
    // A drag from another app has no `dragend`. The pointer is silent until it
    // is over, so this clears a highlight that no `dragleave` has cleared.
    onPointerMoveCapture: () => {
      if (!isSystemDragOver.current) return;
      isSystemDragOver.current = false;
      setHoverPanel.clear();
    },
  };
}
