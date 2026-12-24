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

const api: MosaicApi = {
  ping: () => ipcRenderer.invoke(API_CHANNELS.ping) as Promise<number>,
  exportPng: (bytes, defaultName) =>
    ipcRenderer.invoke(
      API_CHANNELS.exportPng,
      bytes,
      defaultName,
    ) as Promise<ExportResult>,
  exportJpeg: (bytes, defaultName) =>
    ipcRenderer.invoke(
      API_CHANNELS.exportJpeg,
      bytes,
      defaultName,
    ) as Promise<ExportResult>,
  exportTiff: (bytes, defaultName) =>
    ipcRenderer.invoke(
      API_CHANNELS.exportTiff,
      bytes,
      defaultName,
    ) as Promise<ExportResult>,
  exportPdf: (bytes, defaultName) =>
    ipcRenderer.invoke(
      API_CHANNELS.exportPdf,
      bytes,
      defaultName,
    ) as Promise<ExportResult>,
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
  onExportProgress(handler) {
    const listener = (
      _e: Electron.IpcRendererEvent,
      progress: ExportProgress,
    ): void => handler(progress);
    ipcRenderer.on(EXPORT_PROGRESS_CHANNEL, listener);
    return () => {
      ipcRenderer.off(EXPORT_PROGRESS_CHANNEL, listener);
    };
  },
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
  onMenuEvent(handler) {
    const listener = (_e: Electron.IpcRendererEvent, ev: MenuEvent): void =>
      handler(ev);
    ipcRenderer.on("menu:event", listener);
    return () => {
      ipcRenderer.off("menu:event", listener);
    };
  },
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
  onAppEvent(handler) {
    // Main sends `beforeClose` with no payload: the channel IS the event.
    // Forwarding the (undefined) payload is what kept Save in the close
    // prompt from ever saving (design D14).
    const listener = (): void => handler(APP_EVENTS.beforeClose);
    ipcRenderer.on(APP_EVENTS.beforeClose, listener);
    return () => {
      ipcRenderer.off(APP_EVENTS.beforeClose, listener);
    };
  },
  onSelectTab(handler) {
    const listener = (_e: Electron.IpcRendererEvent, tabId: string): void =>
      handler(tabId);
    ipcRenderer.on(SELECT_TAB_CHANNEL, listener);
    return () => {
      ipcRenderer.off(SELECT_TAB_CHANNEL, listener);
    };
  },
};

contextBridge.exposeInMainWorld("api", api);
