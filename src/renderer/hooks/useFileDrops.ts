import type { DragEvent, DragEventHandler, RefObject } from "react";
import { dragKindOf, FILES_MIME, parseFiles } from "../dnd/drag-payload";
import { panelAt, type HitFigure } from "../interaction/figure-hit";
import { figurePoint } from "./useDocumentMenu";
import type { RafHoverSetter } from "./useRafHover";

export interface FileDropsDeps {
  scrollRef: RefObject<HTMLElement>;
  wrapperRef: RefObject<HTMLElement>;
  figurePxPerCssPx: number;
  hit: HitFigure;
  /** The panel that a file is dragged over. */
  setHoverPanel: RafHoverSetter;
  onDropFiles: (paths: readonly string[], panelId: string) => void;
}

export interface FileDropHandlers {
  onDragOver: DragEventHandler<HTMLElement>;
  onDragLeave: DragEventHandler<HTMLElement>;
  onDrop: DragEventHandler<HTMLElement>;
}

/**
 * Drops of files, for the document's root element. It finds the panel by the
 * pointer's place, so that nothing that lies over a panel, such as a handle or
 * a text, needs a handler of its own.
 */
export function useFileDrops(deps: FileDropsDeps): FileDropHandlers {
  const { scrollRef, hit, setHoverPanel, onDropFiles } = deps;

  function panelUnder(e: DragEvent): string | null {
    // The rest of the canvas lies under the toolbar and the side panels.
    const isInPane =
      e.target instanceof Node && scrollRef.current?.contains(e.target);
    if (isInPane !== true) return null;
    const { fx, fy } = figurePoint(deps, e.clientX, e.clientY);
    return panelAt(hit.panelRectsById, fx, fy);
  }

  return {
    onDragOver: (e) => {
      if (dragKindOf(e.dataTransfer.types) !== "files") return;
      e.preventDefault();
      const panelId = panelUnder(e);
      e.dataTransfer.dropEffect = panelId === null ? "none" : "copy";
      setHoverPanel(panelId);
    },
    onDragLeave: (e) => {
      if (dragKindOf(e.dataTransfer.types) !== "files") return;
      const to = e.relatedTarget;
      const isInside = to instanceof Node && e.currentTarget.contains(to);
      if (!isInside) setHoverPanel(null);
    },
    onDrop: (e) => {
      if (dragKindOf(e.dataTransfer.types) !== "files") return;
      e.preventDefault();
      // The queued frame first, or it would bring the highlight back.
      setHoverPanel.flushNow();
      setHoverPanel(null);
      const paths = parseFiles(e.dataTransfer.getData(FILES_MIME));
      const panelId = panelUnder(e);
      if (paths !== null && panelId !== null) onDropFiles(paths, panelId);
    },
  };
}
