/**
 * Single source of truth for the preload→main IPC contract.
 * Imported as a type by the renderer (no runtime code crosses the boundary).
 */

import type { ExportDepth } from "../renderer/model/export-size";
import type { PanelCrop, Rotation } from "../renderer/model/panels";
import type { Calibration } from "../renderer/model/pool";
import type { MosaicFile, MosaicFolder } from "../renderer/model/schema";

export const API_CHANNELS = {
  ping: "mosaic:ping",
  startExport: "mosaic:start-export",
  addExportOverlay: "mosaic:add-export-overlay",
  finishExport: "mosaic:finish-export",
  cancelExport: "mosaic:cancel-export",
  openImages: "mosaic:open-images",
  pickFolder: "mosaic:pick-folder",
  listFolder: "mosaic:list-folder",
  missingFolders: "mosaic:missing-folders",
  watchFolders: "mosaic:watch-folders",
  readPaths: "mosaic:read-paths",
  showInFolder: "mosaic:show-in-folder",
  trustPath: "mosaic:trust-path",
  syncRecentFolders: "mosaic:sync-recent-folders",
  loadWorkingCopy: "mosaic:load-working-copy",
  loadPreview: "mosaic:load-preview",
  projectSave: "mosaic:project-save",
  projectLoad: "mosaic:project-load",
  confirmDiscard: "mosaic:confirm-discard",
  confirmReload: "mosaic:confirm-reload",
  confirmScales: "mosaic:confirm-scales",
  syncTabs: "mosaic:sync-tabs",
  setTheme: "mosaic:set-theme",
  requestClose: "mosaic:request-close",
} as const;

export type ApiChannel = (typeof API_CHANNELS)[keyof typeof API_CHANNELS];

export const MENU_EVENTS = {
  new: "menu:new",
  open: "menu:open",
  openFolder: "menu:open-folder",
  clearRecentFolders: "menu:clear-recent-folders",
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

/** Main→renderer, with a `MenuEvent`. */
export const MENU_EVENT_CHANNEL = "menu:event";

/** Window ▸ <tab name>: carries the tab id, so it isn't a `MenuEvent`. */
export const SELECT_TAB_CHANNEL = "menu:select-tab";

/** File ▸ Open Recent Folder ▸ <folder>: carries the folder's path. */
export const OPEN_RECENT_FOLDER_CHANNEL = "menu:open-recent-folder";

/** Main→renderer, with the path of a watched folder. */
export const FOLDER_CHANGED_CHANNEL = "folders:changed";

/** Main→renderer, with an `ExportProgress`. */
export const EXPORT_PROGRESS_CHANNEL = "export:progress";

/**
 * What main knows about each open tab: enough to build the Window and the Edit
 * menu and to tell whether closing the window would lose work (design D14, D17).
 */
export interface TabSummary {
  id: string;
  title: string;
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

export type ThemeChoice = "system" | "light" | "dark";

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
  | { ok: false; reason: "canceled" }
  | OriginalsProblem
  | { ok: false; reason: "failed"; message: string };

export type OpenImagesMime = "image/png" | "image/jpeg" | "image/tiff";

/** What main knows about an image before any of its pixels are read. */
export interface ImageHeader {
  /** The original's size, after a JPEG's or PNG's rotation tag. */
  width: number;
  height: number;
  bitDepth: 8 | 16;
  /** Only the first page is ever used (large images design D5). */
  pages: number;
  /** Of a gray file that has more than one: only the first is ever used. */
  channels?: number;
  calibration?: Calibration;
  /** Instead of `calibration`, when it may describe paper: for the user to say. */
  printScale?: Calibration;
  /** The file it was read from, as it was just before. */
  stamp: FileStamp;
  /**
   * The file itself, where its path leads there through a link, or through
   * another name of its drive. Only for telling whether two are one file.
   */
  realPath?: string;
}

/** Tells whether a file is still the one that was read. */
export interface FileStamp {
  bytes: number;
  mtimeMs: number;
  /**
   * Of the content, because two files can share size and time. A folder's
   * listing has none: it would have to open every file.
   */
  sample?: string;
}

/** The small picture the editor draws from (large images design D2). */
export interface WorkingCopyDto {
  width: number;
  height: number;
  /** 8-bit, four channels, `width * height * 4` bytes. */
  rgba: Uint8Array;
  /** Of the same reading, so that the picture and its scale belong together. */
  header: ImageHeader;
}

/** Why there is no picture of a file. */
export interface ReadFailure {
  ok: false;
  /** `missing`: the file is gone. `unreadable`: everything else. */
  reason: "missing" | "unreadable";
  /** The refusal's phrase, for the sentence that names the file. */
  message: string;
}

export type WorkingCopyResult =
  | { ok: true; copy: WorkingCopyDto }
  | ReadFailure;

/** A small picture of a file, for the file tree (file tree, design D6). */
export interface PreviewDto {
  /** The original's size, after a JPEG's or PNG's rotation tag. */
  width: number;
  height: number;
  webp: Uint8Array;
}

/** Refuses the same files as a working copy, with the same reasons. */
export type PreviewResult = { ok: true; preview: PreviewDto } | ReadFailure;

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

/** What the file tree shows of a folder (file tree, design D2). */
export type FolderEntry =
  | { kind: "folder"; name: string; path: string }
  | {
      kind: "image";
      name: string;
      path: string;
      mime: OpenImagesMime;
      stamp: FileStamp;
      /** As in `ImageHeader`. */
      realPath?: string;
    };

export type FolderListing =
  /** Subfolders first, then images, each in natural name order. */
  | { ok: true; entries: FolderEntry[] }
  | { ok: false; reason: "missing" | "unreadable" };

/** Each list in the order the paths came in. */
export interface ReadPathsResult {
  folders: string[];
  files: OpenedImageDto[];
  /** One finished sentence per file that can't be used, to show as is. */
  refused: string[];
}

export interface RecentFolder {
  path: string;
  /** The folder's name, and its parent's where two are called the same. */
  label: string;
}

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
  kind: "picture";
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

/** 8-bit. */
export type Rgb = [number, number, number];

/** An area in one colour. An empty panel is two: its border and its inside. */
export interface ExportFill {
  kind: "fill";
  /** In whole px, and inside the figure. */
  clip: PixelRect;
  color: Rgb;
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
  /** What shows wherever no panel does. Always opaque. */
  base: Rgb;
  /**
   * In the order to paint them, which is the editor's: the panels of an old
   * free layout can overlap.
   */
  panels: (ExportPicture | ExportFill)[];
}

/** A placed image's file as the editor knows it. */
export interface ExportOriginal {
  imageId: string;
  filePath: string;
  mime: OpenImagesMime;
  width: number;
  height: number;
  /** Null when the editor has no picture of it: it couldn't be read. */
  stamp: FileStamp | null;
}

export interface ExportRequest {
  /**
   * Made by the renderer, so that it can cancel an export that main has not
   * started yet: while the originals are checked or the save dialog is open.
   */
  exportId: string;
  format: ExportFormat;
  depth: ExportDepth;
  /** 1–100, for JPEG only. */
  quality: number;
  layout: ExportLayout;
  originals: ExportOriginal[];
  /** The files of all tabs' images: an export must not replace one. */
  picturesInUse: string[];
  /** Suggested file name for the save dialog. */
  defaultName: string;
}

export interface ChangedOriginal {
  imageId: string;
  /** What the file holds now. Null when it can't be read any more. */
  header: ImageHeader | null;
}

/** Placed images whose file is no longer what the editor shows. */
export interface OriginalsProblem {
  ok: false;
  reason: "originals";
  /** Ids of images whose file is gone. */
  missing: string[];
  changed: ChangedOriginal[];
}

export type StartExportResult =
  | { ok: true }
  /** `busy`: an export of this or another tab is still running. */
  | { ok: false; reason: "busy" | "canceled" }
  | OriginalsProblem
  | { ok: false; reason: "failed"; message: string };

export interface ExportProgress {
  exportId: string;
  /** 0–1 */
  share: number;
}

export interface SaveProjectInput {
  /**
   * Written as it is, except for each image's `relPath`: main works that out
   * again for the path it writes to, which only it knows after a dialog.
   */
  file: MosaicFile;
  /** Suggested filename for the save dialog (e.g. "untitled.mosaic"). */
  defaultName: string;
  /**
   * The tab's own file (Save on a saved tab): main writes straight to it and
   * shows no dialog. Omitted for an untitled tab and for Save As (design D14).
   */
  filePath?: string;
  /**
   * What `filePath` held when the tab last read or wrote it. Main asks before
   * it overwrites anything else.
   */
  version?: string;
  /** The files of the other tabs, which this one must not take over. */
  openElsewhere?: string[];
}

export type SaveProjectResult =
  | { ok: true; filePath: string; version: string }
  | { ok: false; reason: "canceled" | "write-failed"; message?: string };

export interface MissingImageDto {
  imageId: string;
  filename: string;
  attemptedPaths: string[];
  /** The server it is on, which the app has not asked (`servers.ts`). */
  server?: string;
}

export interface ResolvedImageDto {
  imageId: string;
  /** Where the file is now, which a moved project's saved path isn't. */
  filePath: string;
  mime: OpenImagesMime;
  /** Absent when the file is there but its header can't be read. */
  header?: ImageHeader;
  /** Another file, which is still at the saved place. */
  insteadOf?: string;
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
      /** Differs for any other content of the file. */
      version: string;
      file: MosaicFile;
      images: ResolvedImageDto[];
      missing: MissingImageDto[];
      /** With `path` where each one is now, or as saved when it is gone. */
      folders: MosaicFolder[];
    };

export interface MosaicApi {
  ping(): Promise<number>;
  /**
   * Checks the originals, asks where to save and starts to paint them. Then
   * come any overlays, one after another, and `finishExport`.
   */
  startExport(request: ExportRequest): Promise<StartExportResult>;
  /** False once the export has failed or was cancelled. */
  addExportOverlay(exportId: string, overlay: ExportOverlay): Promise<boolean>;
  /** Resolves once the file has its final name, or with why there is none. */
  finishExport(exportId: string): Promise<ExportResult>;
  /** `startExport` or `finishExport` then gives `canceled`. */
  cancelExport(exportId: string): void;
  onExportProgress(handler: (progress: ExportProgress) => void): () => void;
  /**
   * Asks for images to add. With `locate`, the file name of a missing image, it
   * asks for that one file.
   */
  openImages(locate?: string): Promise<OpenImagesResult>;
  /** Null when the user cancels. */
  pickFolder(): Promise<string | null>;
  /** What lies directly in the folder. Never rejects. */
  listFolder(folder: string): Promise<FolderListing>;
  /** Those that aren't there any more. It reads none of them. Never rejects. */
  missingFolders(folders: string[]): Promise<string[]>;
  /**
   * Replaces the whole set of watched folders; subfolders aren't included. A
   * missing folder is tried again each time.
   */
  watchFolders(folders: string[]): void;
  /** Subscribe to changes in the watched folders, once per burst. */
  onFolderChanged(handler: (folder: string) => void): () => void;
  /** For files and folders dropped from the system. Never rejects. */
  readPaths(paths: string[]): Promise<ReadPathsResult>;
  /**
   * For a file the user dropped, whose server the app may ask from then on.
   * Empty for a file that isn't on the disk.
   */
  pathOfFile(file: File): string;
  /**
   * Shows a file or folder in Finder or File Explorer. Gives a sentence for the
   * user when it can't, such as for one that is gone.
   */
  showInFolder(path: string): Promise<string | null>;
  /**
   * Puts the stored list, newest first, into the File menu. Gives those that
   * still exist, with their labels.
   */
  syncRecentFolders(folders: string[]): Promise<RecentFolder[]>;
  /** Subscribe to File ▸ Open Recent Folder ▸ <folder>. */
  onOpenRecentFolder(handler: (folder: string) => void): () => void;
  /** Reads one image from disk; calls are answered in order. Never rejects. */
  loadWorkingCopy(
    filePath: string,
    mime: OpenImagesMime,
  ): Promise<WorkingCopyResult>;
  /**
   * Reads one image from disk, to fit in `maxPx` × `maxPx`. No request can be
   * taken back, and they are answered in order. Never rejects.
   */
  loadPreview(
    filePath: string,
    mime: OpenImagesMime,
    maxPx: number,
  ): Promise<PreviewResult>;
  saveProject(input: SaveProjectInput): Promise<SaveProjectResult>;
  loadProject(): Promise<LoadProjectResult>;
  onMenuEvent(handler: (event: MenuEvent) => void): () => void;
  /** Native Save / Don't Save / Cancel prompt naming the document. */
  confirmDiscard(docName: string): Promise<DiscardChoice>;
  /** The open project `docName` is newer on disk: whether to load that. */
  confirmReload(docName: string, hasUnsaved: boolean): Promise<boolean>;
  /**
   * Asks whether to export although the scales typed for these files are yet to
   * be checked. True to go on.
   */
  confirmScales(filenames: string[]): Promise<boolean>;
  /** Push the open tabs to main for the Window menu and the close guard. */
  syncTabs(tabs: TabSummary[], activeId: string): void;
  /** For what the system draws of the window, such as its title bar. */
  setTheme(choice: ThemeChoice): void;
  /** Ask main to close the window once every unsaved tab is resolved. */
  requestClose(): void;
  /** Subscribe to main→renderer app events (e.g. save-then-close). */
  onAppEvent(handler: (event: AppEvent) => void): () => void;
  /** Subscribe to Window ▸ <tab name>. */
  onSelectTab(handler: (tabId: string) => void): () => void;
}
