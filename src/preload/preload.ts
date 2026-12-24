import { contextBridge, ipcRenderer } from "electron";
import {
  API_CHANNELS,
  APP_EVENTS,
  EXPORT_PROGRESS_CHANNEL,
  SELECT_TAB_CHANNEL,
  type DiscardChoice,
  type ExportProgress,
  type ExportResult,
  type LoadProjectResult,
  type MenuEvent,
  type MosaicApi,
  type OpenImagesMime,
  type OpenImagesResult,
  type SaveProjectInput,
  type SaveProjectResult,
  type StartExportResult,
  type TabSummary,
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
  openImages: () =>
    ipcRenderer.invoke(API_CHANNELS.openImages) as Promise<OpenImagesResult>,
  loadWorkingCopy: (filePath: string, mime: OpenImagesMime) =>
    ipcRenderer.invoke(
      API_CHANNELS.loadWorkingCopy,
      filePath,
      mime,
    ) as Promise<WorkingCopyResult>,
  saveProject: (input: SaveProjectInput) =>
    ipcRenderer.invoke(
      API_CHANNELS.projectSave,
      input,
    ) as Promise<SaveProjectResult>,
  loadProject: () =>
    ipcRenderer.invoke(API_CHANNELS.projectLoad) as Promise<LoadProjectResult>,
  onMenuEvent: (handler) => subscribe<MenuEvent>("menu:event", handler),
  confirmDiscard: (docName: string) =>
    ipcRenderer.invoke(
      API_CHANNELS.confirmDiscard,
      docName,
    ) as Promise<DiscardChoice>,
  syncTabs: (tabs: TabSummary[], activeId: string) => {
    ipcRenderer.send(API_CHANNELS.syncTabs, tabs, activeId);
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
