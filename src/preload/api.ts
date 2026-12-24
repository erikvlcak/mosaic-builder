/**
 * Single source of truth for the preload→main IPC contract.
 * Imported as a type by the renderer (no runtime code crosses the boundary).
 */

import type { PanelCrop, Rotation } from "../renderer/model/panels";
import type { Calibration } from "../renderer/model/pool";
import type { MosaicFile } from "../renderer/model/schema";

export const API_CHANNELS = {
  ping: "mosaic:ping",
  exportPng: "mosaic:export-png",
  exportJpeg: "mosaic:export-jpeg",
  exportTiff: "mosaic:export-tiff",
  exportPdf: "mosaic:export-pdf",
  openImages: "mosaic:open-images",
  loadWorkingCopy: "mosaic:load-working-copy",
  projectSave: "mosaic:project-save",
  projectLoad: "mosaic:project-load",
  confirmDiscard: "mosaic:confirm-discard",
  syncTabs: "mosaic:sync-tabs",
  requestClose: "mosaic:request-close",
} as const;

export type ApiChannel = (typeof API_CHANNELS)[keyof typeof API_CHANNELS];

export const MENU_EVENTS = {
  new: "menu:new",
  open: "menu:open",
  save: "menu:save",
  saveAs: "menu:save-as",
  exportPng: "menu:export-png",
  exportJpeg: "menu:export-jpeg",
  exportTiff: "menu:export-tiff",
  exportPdf: "menu:export-pdf",
  undo: "menu:undo",
  redo: "menu:redo",
  // View-menu canvas zoom. These replace the Electron resetZoom/zoomIn/
  // zoomOut roles: the roles zoomed the WEBPAGE on the same accelerators
  // the canvas zoom wants (⌘+/⌘−/⌘0), so the two raced. Canvas zoom is
  // menu-driven and single-bound.
  zoomIn: "menu:zoom-in",
  zoomOut: "menu:zoom-out",
  zoomFit: "menu:zoom-fit",
  zoomActual: "menu:zoom-actual",
  closeTab: "menu:close-tab",
  nextTab: "menu:next-tab",
  prevTab: "menu:prev-tab",
} as const;

export type MenuEvent = (typeof MENU_EVENTS)[keyof typeof MENU_EVENTS];

/** Window ▸ <tab name>: carries the tab id, so it isn't a `MenuEvent`. */
export const SELECT_TAB_CHANNEL = "menu:select-tab";

/**
 * What main knows about each open tab: enough to build the Window menu and
 * to tell whether closing the window would lose work (design D14, D17).
 */
export interface TabSummary {
  id: string;
  title: string;
  dirty: boolean;
}

/**
 * Main→renderer push events not tied to a menu item. `beforeClose` fires when
 * the window is closing (or the app quitting) while a tab has unsaved
 * changes: the renderer asks about each such tab in turn and calls
 * `requestClose()` once all are saved or discarded. Cancel sends nothing, and
 * the window stays open.
 */
export const APP_EVENTS = {
  beforeClose: "app:before-close",
} as const;

export type AppEvent = (typeof APP_EVENTS)[keyof typeof APP_EVENTS];

/** User's choice in the unsaved-changes confirmation dialog. */
export type DiscardChoice = "save" | "discard" | "cancel";

export type ExportResult =
  | { ok: true; filePath: string; bytesWritten: number }
  | {
      ok: false;
      reason: "canceled" | "render-failed" | "ipc-failed" | "write-failed";
      message?: string;
    };

/** Back-compat alias so `export/png.ts` and existing tests still type-check. */
export type ExportPngResult = ExportResult;

export type OpenImagesMime = "image/png" | "image/jpeg" | "image/tiff";

/** What main knows about an image before any of its pixels are read. */
export interface ImageHeader {
  /** The original's size, after a JPEG's or PNG's rotation tag. */
  width: number;
  height: number;
  bitDepth: 8 | 16;
  /** Only the first page is ever used (large images design D5). */
  pages: number;
  calibration?: Calibration;
}

/** The small picture the editor draws from (large images design D2). */
export interface WorkingCopyDto {
  width: number;
  height: number;
  /** 8-bit, four channels, `width * height * 4` bytes. */
  rgba: Uint8Array;
}

export type WorkingCopyResult =
  | { ok: true; copy: WorkingCopyDto }
  | {
      ok: false;
      /** `missing`: the file is gone. `unreadable`: everything else. */
      reason: "missing" | "unreadable";
      /** The refusal's phrase, for a log or a tooltip. */
      message: string;
    };

/** A picked file. Its pixels come later, through `loadWorkingCopy`. */
export type OpenedImageDto = ImageHeader & {
  filePath: string;
  mime: OpenImagesMime;
};

export type OpenImagesResult =
  | { canceled: true }
  | {
      canceled: false;
      /** The usable files, in the order they were picked. */
      files: OpenedImageDto[];
      /** One finished sentence per file that can't be used, to show as is. */
      refused: string[];
    };

export type ExportFormat = "png" | "jpeg" | "tiff" | "pdf";

/** In px of the finished file. */
export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One placed image, as the export paints it from the original. */
export interface ExportPicture {
  filePath: string;
  mime: OpenImagesMime;
  /**
   * The panel's part on the figure, in whole px: nothing is painted outside
   * it. Empty for a panel wholly off the figure.
   */
  clip: PixelRect;
  /**
   * Where the whole cropped image lands once it is flipped, then rotated.
   * Fractional, and larger than `clip` when zoomed in.
   */
  target: PixelRect;
  crop: PanelCrop | null;
  rotation: Rotation;
  flipH: boolean;
  flipV: boolean;
}

/** What the canvas code draws on top, for one part of the figure. */
export interface ExportOverlay extends PixelRect {
  /** 8-bit, straight alpha, `width * height * 4` bytes. */
  rgba: Uint8Array;
}

/** Everything of a figure except what the canvas code draws on top. */
export interface ExportLayout {
  width: number;
  height: number;
  /** 8-bit RGB of what shows wherever no picture does. Always opaque. */
  base: [number, number, number];
  pictures: ExportPicture[];
}

export interface SaveProjectInput {
  /**
   * Already-built MosaicFile from the renderer (currently always v2; v1 is
   * read-only — produced only by validating legacy on-disk files). Main
   * process writes it to disk after picking a path; main does NOT mutate
   * the file other than possibly re-stamping `modifiedAt` (caller passes a
   * fresh value).
   */
  file: MosaicFile;
  /** Suggested filename for the save dialog (e.g. "untitled.mosaic"). */
  defaultName: string;
  /**
   * The tab's own file (Save on a saved tab): main writes straight to it and
   * shows no dialog. Omitted for an untitled tab and for Save As (design D14).
   */
  filePath?: string;
}

export type SaveProjectResult =
  | { ok: true; filePath: string }
  | { ok: false; reason: "canceled" | "write-failed"; message?: string };

export interface MissingImageDto {
  imageId: string;
  filename: string;
  attemptedPaths: string[];
}

export interface ResolvedImageDto {
  imageId: string;
  /** Where the file is now, which a moved project's saved path isn't. */
  filePath: string;
  mime: OpenImagesMime;
  /** Absent when the file is there but its header can't be read. */
  header?: ImageHeader;
}

export type LoadProjectResult =
  | {
      ok: false;
      reason: "canceled" | "validation-failed" | "read-failed";
      message?: string;
    }
  | {
      ok: true;
      filePath: string;
      file: MosaicFile;
      images: ResolvedImageDto[];
      missing: MissingImageDto[];
    };

export interface MosaicApi {
  ping(): Promise<number>;
  exportPng(bytes: Uint8Array, defaultName: string): Promise<ExportResult>;
  exportJpeg(bytes: Uint8Array, defaultName: string): Promise<ExportResult>;
  exportTiff(bytes: Uint8Array, defaultName: string): Promise<ExportResult>;
  exportPdf(bytes: Uint8Array, defaultName: string): Promise<ExportResult>;
  openImages(): Promise<OpenImagesResult>;
  /** Reads one image from disk; calls are answered in order. Never rejects. */
  loadWorkingCopy(
    filePath: string,
    mime: OpenImagesMime,
  ): Promise<WorkingCopyResult>;
  saveProject(input: SaveProjectInput): Promise<SaveProjectResult>;
  loadProject(): Promise<LoadProjectResult>;
  onMenuEvent(handler: (event: MenuEvent) => void): () => void;
  /** Native Save / Don't Save / Cancel prompt naming the document. */
  confirmDiscard(docName: string): Promise<DiscardChoice>;
  /** Push the open tabs to main for the Window menu and the close guard. */
  syncTabs(tabs: TabSummary[], activeId: string): void;
  /** Ask main to close the window once every unsaved tab is resolved. */
  requestClose(): void;
  /** Subscribe to main→renderer app events (e.g. save-then-close). */
  onAppEvent(handler: (event: AppEvent) => void): () => void;
  /** Subscribe to Window ▸ <tab name>. */
  onSelectTab(handler: (tabId: string) => void): () => void;
}
