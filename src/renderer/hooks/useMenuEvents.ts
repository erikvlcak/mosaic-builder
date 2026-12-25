import { useEffect, useRef } from "react";
import type { MenuEvent } from "../../preload/api";

/** Menu events the shell handles itself; everything else goes to a document. */
export interface ShellMenuHandlers {
  /** May be async — fire-and-forget; errors should be surfaced via toasts. */
  onNew: () => void;
  /** May be async — fire-and-forget; errors should be surfaced via toasts. */
  onOpen: () => void | Promise<void>;
  onCloseTab: () => void;
  onNextTab: () => void;
  onPrevTab: () => void;
  onClearRecentFolders: () => void;
  /** Every other menu event, for the active document. */
  onDocumentEvent: (ev: MenuEvent) => void;
}

export interface DocumentMenuHandlers {
  onOpenFolder: () => void;
  /**
   * May be async and resolve to a saved-success boolean — fire-and-forget
   * here; the return is used elsewhere (close-then-save flow). Errors should
   * be surfaced via toasts.
   */
  onSave: () => void | Promise<unknown>;
  /** May be async — fire-and-forget; errors should be surfaced via toasts. */
  onSaveAs: () => void | Promise<void>;
  onExportPng: () => void;
  onExportJpeg: () => void;
  onExportTiff: () => void;
  onExportPdf: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomFit: () => void;
  onZoomActual: () => void;
}

/**
 * The one `onMenuEvent` subscription (design D15): tab-level events stay in
 * the shell, the rest are routed to the active document.
 */
export function useMenuEvents(handlers: ShellMenuHandlers): void {
  const ref = useRef(handlers);
  ref.current = handlers;
  useEffect(() => {
    const unsubscribe = window.api.onMenuEvent((ev) => {
      const h = ref.current;
      switch (ev) {
        case "menu:new":
          h.onNew();
          break;
        case "menu:open":
          void h.onOpen();
          break;
        case "menu:close-tab":
          h.onCloseTab();
          break;
        case "menu:next-tab":
          h.onNextTab();
          break;
        case "menu:prev-tab":
          h.onPrevTab();
          break;
        case "menu:clear-recent-folders":
          h.onClearRecentFolders();
          break;
        default:
          h.onDocumentEvent(ev);
      }
    });
    return unsubscribe;
  }, []);
}

export function routeDocumentMenuEvent(
  ev: MenuEvent,
  h: DocumentMenuHandlers,
): void {
  switch (ev) {
    case "menu:open-folder":
      h.onOpenFolder();
      break;
    case "menu:save":
      void h.onSave();
      break;
    case "menu:save-as":
      void h.onSaveAs();
      break;
    case "menu:export-png":
      h.onExportPng();
      break;
    case "menu:export-jpeg":
      h.onExportJpeg();
      break;
    case "menu:export-tiff":
      h.onExportTiff();
      break;
    case "menu:export-pdf":
      h.onExportPdf();
      break;
    case "menu:undo":
      h.onUndo();
      break;
    case "menu:redo":
      h.onRedo();
      break;
    case "menu:zoom-in":
      h.onZoomIn();
      break;
    case "menu:zoom-out":
      h.onZoomOut();
      break;
    case "menu:zoom-fit":
      h.onZoomFit();
      break;
    case "menu:zoom-actual":
      h.onZoomActual();
      break;
  }
}
