import { contextBridge, ipcRenderer, webUtils } from "electron";
import {
  API_CHANNELS,
  APP_EVENTS,
  EXPORT_PROGRESS_CHANNEL,
  FOLDER_CHANGED_CHANNEL,
  MENU_EVENT_CHANNEL,
  OPEN_RECENT_FOLDER_CHANNEL,
  SELECT_TAB_CHANNEL,
  type DiscardChoice,
  type ExportProgress,
  type ExportResult,
  type FolderListing,
  type LoadProjectResult,
  type MenuEvent,
  type MosaicApi,
  type OpenImagesMime,
  type OpenImagesResult,
  type PreviewResult,
  type ReadPathsResult,
  type RecentFolder,
  type SaveProjectInput,
  type SaveProjectResult,
  type StartExportResult,
  type TabSummary,
  type ThemeChoice,
  type WorkingCopyResult,
} from "./api";

function subscribe<T>(
  channel: string,
  handler: (payload: T) => void,
): () => void {
  const listener = (_e: Electron.IpcRendererEvent, payload: T): void =>
    handler(payload);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.off(channel, listener);
  };
}

const api: MosaicApi = {
  ping: () => ipcRenderer.invoke(API_CHANNELS.ping) as Promise<number>,
  startExport: (request) =>
    ipcRenderer.invoke(
      API_CHANNELS.startExport,
      request,
    ) as Promise<StartExportResult>,
  addExportOverlay: (exportId, overlay) =>
    ipcRenderer.invoke(
      API_CHANNELS.addExportOverlay,
      exportId,
      overlay,
    ) as Promise<boolean>,
  finishExport: (exportId) =>
    ipcRenderer.invoke(
      API_CHANNELS.finishExport,
      exportId,
    ) as Promise<ExportResult>,
  cancelExport: (exportId) => {
    ipcRenderer.send(API_CHANNELS.cancelExport, exportId);
  },
  onExportProgress: (handler) =>
    subscribe<ExportProgress>(EXPORT_PROGRESS_CHANNEL, handler),
  openImages: (locate) =>
    ipcRenderer.invoke(
      API_CHANNELS.openImages,
      locate,
    ) as Promise<OpenImagesResult>,
  pickFolder: () =>
    ipcRenderer.invoke(API_CHANNELS.pickFolder) as Promise<string | null>,
  listFolder: (folder) =>
    ipcRenderer.invoke(
      API_CHANNELS.listFolder,
      folder,
    ) as Promise<FolderListing>,
  missingFolders: (folders) =>
    ipcRenderer.invoke(API_CHANNELS.missingFolders, folders) as Promise<
      string[]
    >,
  watchFolders: (folders) => {
    ipcRenderer.send(API_CHANNELS.watchFolders, folders);
  },
  onFolderChanged: (handler) =>
    subscribe<string>(FOLDER_CHANGED_CHANNEL, handler),
  readPaths: (paths) =>
    ipcRenderer.invoke(
      API_CHANNELS.readPaths,
      paths,
    ) as Promise<ReadPathsResult>,
  pathOfFile: (file) => {
    const path = webUtils.getPathForFile(file);
    if (path !== "") ipcRenderer.send(API_CHANNELS.trustPath, path);
    return path;
  },
  showInFolder: (path) =>
    ipcRenderer.invoke(API_CHANNELS.showInFolder, path) as Promise<
      string | null
    >,
  syncRecentFolders: (folders) =>
    ipcRenderer.invoke(API_CHANNELS.syncRecentFolders, folders) as Promise<
      RecentFolder[]
    >,
  onOpenRecentFolder: (handler) =>
    subscribe<string>(OPEN_RECENT_FOLDER_CHANNEL, handler),
  loadWorkingCopy: (filePath: string, mime: OpenImagesMime) =>
    ipcRenderer.invoke(
      API_CHANNELS.loadWorkingCopy,
      filePath,
      mime,
    ) as Promise<WorkingCopyResult>,
  loadPreview: (filePath: string, mime: OpenImagesMime, maxPx: number) =>
    ipcRenderer.invoke(
      API_CHANNELS.loadPreview,
      filePath,
      mime,
      maxPx,
    ) as Promise<PreviewResult>,
  saveProject: (input: SaveProjectInput) =>
    ipcRenderer.invoke(
      API_CHANNELS.projectSave,
      input,
    ) as Promise<SaveProjectResult>,
  loadProject: () =>
    ipcRenderer.invoke(API_CHANNELS.projectLoad) as Promise<LoadProjectResult>,
  onMenuEvent: (handler) => subscribe<MenuEvent>(MENU_EVENT_CHANNEL, handler),
  confirmDiscard: (docName: string) =>
    ipcRenderer.invoke(
      API_CHANNELS.confirmDiscard,
      docName,
    ) as Promise<DiscardChoice>,
  confirmReload: (docName: string, hasUnsaved: boolean) =>
    ipcRenderer.invoke(
      API_CHANNELS.confirmReload,
      docName,
      hasUnsaved,
    ) as Promise<boolean>,
  confirmScales: (filenames: string[]) =>
    ipcRenderer.invoke(
      API_CHANNELS.confirmScales,
      filenames,
    ) as Promise<boolean>,
  syncTabs: (tabs: TabSummary[], activeId: string) => {
    ipcRenderer.send(API_CHANNELS.syncTabs, tabs, activeId);
  },
  setTheme: (choice: ThemeChoice) => {
    ipcRenderer.send(API_CHANNELS.setTheme, choice);
  },
  requestClose: () => {
    ipcRenderer.send(API_CHANNELS.requestClose);
  },
  onAppEvent: (handler) =>
    // Main sends `beforeClose` with no payload: the channel IS the event.
    // Forwarding the (undefined) payload is what kept Save in the close
    // prompt from ever saving (design D14).
    subscribe(APP_EVENTS.beforeClose, () => handler(APP_EVENTS.beforeClose)),
  onSelectTab: (handler) => subscribe<string>(SELECT_TAB_CHANNEL, handler),
};

contextBridge.exposeInMainWorld("api", api);
