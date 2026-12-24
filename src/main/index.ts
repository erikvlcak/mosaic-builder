import { app, BrowserWindow, dialog, ipcMain, utilityProcess } from "electron";
import path from "node:path";
import { resolveWindowConfig } from "./window";
import { installMenu } from "./menu";
import {
  API_CHANNELS,
  APP_EVENTS,
  EXPORT_PROGRESS_CHANNEL,
  type DiscardChoice,
  type ExportOverlay,
  type ExportProgress,
  type ExportRequest,
  type TabSummary,
} from "../preload/api";
import {
  pickExportPath,
  pickJpegSavePath,
  pickMosaicOpenPath,
  pickMosaicSavePath,
  pickPdfSavePath,
  pickPngSavePath,
  pickTiffSavePath,
  type PickPathInput,
  type PickPathResult,
} from "./dialogs";
import type { ExportProcess } from "./export/export-host";
import { createExports } from "./export/exports";
import { writeBytesToPath, writePngFile } from "./fs-write";
import {
  createImageHelper,
  loadWorkingCopy,
  type HelperProcess,
} from "./images/helper-host";
import type { ImageMime } from "./mime";
import { pickAndProbeImages } from "./open-images";
import { saveProject, loadProjectFromPath } from "./project-io";
import type { SaveProjectInput } from "../preload/api";

// `vite-plugin-electron` sets this on process.env at dev-server start.
const DEV_URL =
  typeof process.env.VITE_DEV_SERVER_URL === "string"
    ? process.env.VITE_DEV_SERVER_URL
    : undefined;

let mainWindow: BrowserWindow | null = null;

/** `__dirname`, because the built helper lies next to this file's bundle. */
function forkImageHelper(): HelperProcess {
  const child = utilityProcess.fork(path.join(__dirname, "image-helper.js"));
  return {
    postMessage: (m) => child.postMessage(m),
    onMessage: (cb) => child.on("message", cb),
    onExit: (cb) => child.on("exit", cb),
  };
}

const imageHelper = createImageHelper(forkImageHelper);

function forkExportHelper(): ExportProcess {
  const child = utilityProcess.fork(path.join(__dirname, "export-helper.js"));
  return {
    postMessage: (c) => child.postMessage(c),
    onMessage: (cb) => child.on("message", cb),
    onSpawn: (cb) => child.once("spawn", cb),
    onExit: (cb) => child.on("exit", cb),
    kill: () => child.kill(),
  };
}

const figureExports = createExports({
  fork: forkExportHelper,
  probe: (filePath, mime) => imageHelper.probe(filePath, mime),
  tempDir: app.getPath("temp"),
});

// The open tabs each window last pushed (api.syncTabs), keyed by window id.
// The window `close` handler holds the close while any of them is dirty.
const tabsByWindow = new Map<number, TabSummary[]>();
// Set true once the renderer has resolved every unsaved tab (requestClose),
// so the next `close` proceeds without asking again.
let allowClose = false;
// Set by `before-quit`. A close held for unsaved tabs cancels the quit, so
// the close handler moves it to `quitAfterClose`, and requestClose resumes
// the quit instead of only closing the window (B14).
let quitting = false;
let quitAfterClose = false;

/**
 * Native three-choice unsaved-changes prompt. Returns the user's decision.
 * Buttons are ordered so the default (0) is the safe "Save" and Escape maps to
 * "Cancel".
 */
async function promptUnsavedChanges(
  parent: BrowserWindow,
  docName: string,
): Promise<DiscardChoice> {
  const { response } = await dialog.showMessageBox(parent, {
    type: "warning",
    buttons: ["Save", "Don't Save", "Cancel"],
    defaultId: 0,
    cancelId: 2,
    title: "Unsaved changes",
    message: `"${docName}" has unsaved changes.`,
    detail: "Do you want to save them before continuing?",
    noLink: true,
  });
  return response === 0 ? "save" : response === 1 ? "discard" : "cancel";
}

function createWindow(): void {
  const preloadPath = path.join(__dirname, "../preload/preload.js");

  const cfg = resolveWindowConfig({
    preloadPath,
    devServerUrl: DEV_URL,
  });

  mainWindow = new BrowserWindow({
    width: cfg.width,
    height: cfg.height,
    show: cfg.show,
    backgroundColor: cfg.backgroundColor,
    webPreferences: cfg.webPreferences,
  });

  installMenu(mainWindow);
  const windowId = mainWindow.id;

  mainWindow.once("ready-to-show", () => {
    mainWindow?.show();
  });

  if (cfg.loadTarget.kind === "url") {
    void mainWindow.loadURL(cfg.loadTarget.url);
    mainWindow.webContents.openDevTools({ mode: "detach" });
  } else {
    const indexHtml = path.join(__dirname, "../../dist/renderer/index.html");
    void mainWindow.loadFile(indexHtml);
  }

  mainWindow.on("close", (event) => {
    const anyDirty = (tabsByWindow.get(windowId) ?? []).some((t) => t.dirty);
    if (allowClose || !anyDirty || mainWindow === null) return;
    // Hold the window open; the renderer asks about each unsaved tab in turn
    // and calls requestClose() once all are saved or discarded.
    event.preventDefault();
    quitAfterClose = quitting;
    quitting = false;
    mainWindow.webContents.send(APP_EVENTS.beforeClose);
  });

  // A dead renderer can't answer `beforeClose`; drop its tabs so the window
  // can still close (and the app quit) without asking.
  mainWindow.webContents.on("render-process-gone", () => {
    tabsByWindow.delete(windowId);
  });

  // Nobody is left to finish an export, or to cancel it, once the page that
  // started it is gone (large images, design D21). `did-navigate` is Reload.
  const cancelExport = (): void => void figureExports.cancel();
  mainWindow.webContents.on("render-process-gone", cancelExport);
  mainWindow.webContents.on("did-navigate", cancelExport);

  mainWindow.on("closed", () => {
    cancelExport();
    mainWindow = null;
    tabsByWindow.delete(windowId);
    allowClose = false;
    quitAfterClose = false;
  });
}

type Picker = (input: PickPathInput) => Promise<PickPathResult>;

async function handleExport(
  event: Electron.IpcMainInvokeEvent,
  bytes: Uint8Array,
  defaultName: string,
  picker: Picker,
  allowedExt: readonly string[],
): Promise<
  | { ok: true; filePath: string; bytesWritten: number }
  | { ok: false; reason: "canceled" | "write-failed"; message?: string }
> {
  const senderWindow = BrowserWindow.fromWebContents(event.sender);
  const picked = await picker({ parentWindow: senderWindow, defaultName });
  if (picked.canceled || picked.filePath === undefined) {
    return { ok: false, reason: "canceled" };
  }
  try {
    if (allowedExt.length === 1 && allowedExt[0] === ".png") {
      await writePngFile(picked.filePath, bytes);
    } else {
      await writeBytesToPath(picked.filePath, bytes, allowedExt);
    }
    return {
      ok: true,
      filePath: picked.filePath,
      bytesWritten: bytes.byteLength,
    };
  } catch (err) {
    return {
      ok: false,
      reason: "write-failed",
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

function registerIpc(): void {
  ipcMain.handle(API_CHANNELS.ping, () => Date.now());

  ipcMain.handle(
    API_CHANNELS.exportPng,
    (event, bytes: Uint8Array, defaultName: string) =>
      handleExport(event, bytes, defaultName, pickPngSavePath, [".png"]),
  );

  ipcMain.handle(
    API_CHANNELS.exportJpeg,
    (event, bytes: Uint8Array, defaultName: string) =>
      handleExport(event, bytes, defaultName, pickJpegSavePath, [
        ".jpg",
        ".jpeg",
      ]),
  );

  ipcMain.handle(
    API_CHANNELS.exportTiff,
    (event, bytes: Uint8Array, defaultName: string) =>
      handleExport(event, bytes, defaultName, pickTiffSavePath, [
        ".tif",
        ".tiff",
      ]),
  );

  ipcMain.handle(
    API_CHANNELS.exportPdf,
    (event, bytes: Uint8Array, defaultName: string) =>
      handleExport(event, bytes, defaultName, pickPdfSavePath, [".pdf"]),
  );

  ipcMain.handle(API_CHANNELS.startExport, (event, request: ExportRequest) =>
    figureExports.start(request, {
      pickPath: () =>
        pickExportPath(request.format, {
          parentWindow: BrowserWindow.fromWebContents(event.sender),
          defaultName: request.defaultName,
        }),
      onProgress: (exportId, share) => {
        if (event.sender.isDestroyed()) return;
        const progress: ExportProgress = { exportId, share };
        event.sender.send(EXPORT_PROGRESS_CHANNEL, progress);
      },
    }),
  );

  ipcMain.handle(
    API_CHANNELS.addExportOverlay,
    (_event, exportId: string, overlay: ExportOverlay) =>
      figureExports.addOverlay(exportId, overlay),
  );

  ipcMain.handle(API_CHANNELS.finishExport, (_event, exportId: string) =>
    figureExports.finish(exportId),
  );

  ipcMain.on(API_CHANNELS.cancelExport, (_event, exportId: string) => {
    void figureExports.cancel(exportId);
  });

  ipcMain.handle(API_CHANNELS.openImages, async (event) => {
    const senderWindow = BrowserWindow.fromWebContents(event.sender);
    return pickAndProbeImages({
      parentWindow: senderWindow,
      showOpenDialog: (parent, options) =>
        parent !== null
          ? dialog.showOpenDialog(parent, options)
          : dialog.showOpenDialog(options),
      probe: (filePath, mime) => imageHelper.probe(filePath, mime),
    });
  });

  ipcMain.handle(
    API_CHANNELS.loadWorkingCopy,
    (_event, filePath: string, mime: ImageMime) =>
      loadWorkingCopy(imageHelper, filePath, mime),
  );

  ipcMain.handle(API_CHANNELS.projectSave, (event, input: SaveProjectInput) => {
    const senderWindow = BrowserWindow.fromWebContents(event.sender);
    return saveProject(input, (defaultName) =>
      pickMosaicSavePath({ parentWindow: senderWindow, defaultName }),
    );
  });

  ipcMain.handle(
    API_CHANNELS.confirmDiscard,
    async (event, docName: string) => {
      const senderWindow = BrowserWindow.fromWebContents(event.sender);
      if (senderWindow === null) return "discard" as DiscardChoice;
      return promptUnsavedChanges(senderWindow, docName);
    },
  );

  ipcMain.on(
    API_CHANNELS.syncTabs,
    (event, tabs: TabSummary[], activeId: string) => {
      const senderWindow = BrowserWindow.fromWebContents(event.sender);
      if (senderWindow === null) return;
      tabsByWindow.set(senderWindow.id, tabs);
      installMenu(senderWindow, tabs, activeId);
    },
  );

  ipcMain.on(API_CHANNELS.requestClose, (event) => {
    const senderWindow = BrowserWindow.fromWebContents(event.sender);
    if (senderWindow === null) return;
    // Every unsaved tab was saved or discarded; bypass the guard.
    allowClose = true;
    if (quitAfterClose) app.quit();
    else senderWindow.close();
  });

  ipcMain.handle(API_CHANNELS.projectLoad, async (event) => {
    const senderWindow = BrowserWindow.fromWebContents(event.sender);
    const picked = await pickMosaicOpenPath({ parentWindow: senderWindow });
    if (picked.canceled || picked.filePath === undefined) {
      return { ok: false, reason: "canceled" } as const;
    }
    const r = await loadProjectFromPath(picked.filePath, (filePath, mime) =>
      imageHelper.probe(filePath, mime),
    );
    if (!r.ok) {
      return {
        ok: false,
        reason: "validation-failed",
        message: r.error,
      } as const;
    }
    return {
      ok: true,
      filePath: picked.filePath,
      file: r.file,
      images: r.images,
      missing: r.missing,
    } as const;
  });
}

app
  .whenReady()
  .then(() => {
    registerIpc();
    createWindow();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  })
  .catch((err: unknown) => {
    // A synchronous throw during setup would otherwise fail silently. Surface
    // it (log + native dialog) so the user isn't left with a dead app, then
    // quit — there's no recoverable state at this point.
    const message = err instanceof Error ? err.message : String(err);
    console.error("Fatal error during startup:", err);
    dialog.showErrorBox("Mosaic Builder failed to start", message);
    app.quit();
  });

app.on("before-quit", () => {
  quitting = true;
});

// Quitting ends the export process, but only main can remove its files.
app.on("will-quit", (event) => {
  if (!figureExports.hasFiles()) return;
  event.preventDefault();
  void figureExports.cancel().finally(() => app.quit());
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
