import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeTheme,
  screen,
  shell,
  utilityProcess,
} from "electron";
import path from "node:path";
import { resolveWindowConfig } from "./window";
import { readPlace, savePlace, withinScreens } from "./window-place";
import { installEditMenu } from "./edit-menu";
import { createLeaveGuard, type LeaveGuard } from "./leave-guard";
import { installMenu, installMenuWithoutWindow } from "./menu";
import {
  API_CHANNELS,
  EXPORT_PROGRESS_CHANNEL,
  FOLDER_CHANGED_CHANNEL,
  MENU_EVENT_CHANNEL,
  MENU_EVENTS,
  type DiscardChoice,
  type ExportOverlay,
  type ExportProgress,
  type ExportRequest,
  type MenuEvent,
  type TabSummary,
  type ThemeChoice,
} from "../preload/api";
import {
  pickExportPath,
  pickFolder,
  pickMosaicOpenPath,
  pickMosaicSavePath,
} from "./dialogs";
import type { Disk } from "./disk/disk";
import {
  createDiskHost,
  DISK_THREADS,
  type DiskProcess,
} from "./disk/disk-host";
import { isSilent } from "./disk/silent";
import { showInFolder } from "./show-in-folder";
import type { ExportProcess } from "./export/export-host";
import { createExports } from "./export/exports";
import { recentFolders } from "./folders/recent-folders";
import {
  createFolderWatches,
  type FolderWatches,
} from "./folders/watch-folders";
import { guardFolders, guardHelper } from "./guarded-reads";
import {
  createImageHelper,
  loadPreview,
  loadWorkingCopy,
  type HelperProcess,
} from "./images/helper-host";
import { messageOf } from "../renderer/model/message-of";
import type { ImageMime } from "./mime";
import { pickAndProbeImages, readPaths } from "./open-images";
import { saveProject, loadProjectFromPath } from "./project-io";
import { createServers } from "./servers";
import { removeLeftovers } from "./working-folders";
import type { SaveProjectInput } from "../preload/api";

// `vite-plugin-electron` sets this on process.env at dev-server start.
const DEV_URL =
  typeof process.env.VITE_DEV_SERVER_URL === "string"
    ? process.env.VITE_DEV_SERVER_URL
    : undefined;

let mainWindow: BrowserWindow | null = null;

const PLACE_FILE = path.join(app.getPath("userData"), "window.json");

/** `__dirname`, because the built helper lies next to this file's bundle. */
function forkImageHelper(): HelperProcess {
  const child = utilityProcess.fork(path.join(__dirname, "image-helper.js"));
  return {
    postMessage: (m) => child.postMessage(m),
    onMessage: (cb) => child.on("message", cb),
    onExit: (cb) => child.on("exit", cb),
    kill: () => child.kill(),
  };
}

function forkDiskHelper(): DiskProcess {
  const child = utilityProcess.fork(
    path.join(__dirname, "disk-helper.js"),
    [],
    // It counts only when it is there as the process starts.
    { env: { ...process.env, UV_THREADPOOL_SIZE: String(DISK_THREADS) } },
  );
  return {
    postMessage: (r) => child.postMessage(r),
    onMessage: (cb) => child.on("message", cb),
    onExit: (cb) => child.on("exit", cb),
    kill: () => child.kill(),
  };
}

const disk: Disk = createDiskHost(forkDiskHelper);

const servers = createServers({
  file: path.join(app.getPath("userData"), "servers.json"),
});
const folders = guardFolders(servers.refused, disk);

const imageHelper = guardHelper(
  createImageHelper(forkImageHelper, (file) => disk.stat(file)),
  servers.refused,
);

// In a process of its own, so that a huge or damaged file in an open folder
// neither delays an import nor fails it (file tree, design D6).
const previewHelper = guardHelper(
  createImageHelper(forkImageHelper, (file) => disk.stat(file)),
  servers.refused,
);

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
  refused: servers.refused,
  fork: forkExportHelper,
  probe: imageHelper.probe,
  tempDir: app.getPath("temp"),
  disk,
});

const guardsByWindow = new Map<number, LeaveGuard>();
const watchesByWindow = new Map<number, FolderWatches>();
let lastFolderSync = 0;
// A menu command chosen without a window, for the one it opened. The page can
// take it once it has pushed its tabs.
let firstCommand: MenuEvent | null = null;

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

/** Another program has changed the project file since the tab last saw it. */
async function promptChangedOnDisk(
  parent: BrowserWindow,
  name: string,
): Promise<"overwrite" | "save-as" | "cancel"> {
  const { response } = await dialog.showMessageBox(parent, {
    type: "warning",
    buttons: ["Save As…", "Overwrite", "Cancel"],
    defaultId: 0,
    cancelId: 2,
    title: "Changed on disk",
    message: `"${name}" was changed on disk since you opened or saved it.`,
    detail: "Overwriting it loses those changes.",
    noLink: true,
  });
  return response === 0 ? "save-as" : response === 1 ? "overwrite" : "cancel";
}

async function promptReload(
  parent: BrowserWindow,
  docName: string,
  hasUnsaved: boolean,
): Promise<boolean> {
  const { response } = await dialog.showMessageBox(parent, {
    type: "question",
    buttons: ["Load Newer Version", "Keep This One"],
    defaultId: hasUnsaved ? 1 : 0,
    cancelId: 1,
    title: "Changed on disk",
    message: `"${docName}" is already open, and was changed on disk since then.`,
    detail: hasUnsaved
      ? "Loading the newer version loses your unsaved changes."
      : "Do you want to load the newer version?",
    noLink: true,
  });
  return response === 0;
}

async function promptScales(
  parent: BrowserWindow,
  filenames: readonly string[],
): Promise<boolean> {
  const one = filenames.length === 1;
  const { response } = await dialog.showMessageBox(parent, {
    type: "warning",
    buttons: ["Cancel", "Export Anyway"],
    defaultId: 0,
    cancelId: 0,
    title: "Check the scale",
    message: one
      ? `The scale bar of ${filenames[0]} may be wrong.`
      : `The scale bars of ${filenames.length} images may be wrong.`,
    detail: `${one ? "The image has" : `${filenames.join(", ")} have`} another size in pixels since the scale was typed. Press "Check scale" on the panel to look at it.`,
    noLink: true,
  });
  return response === 1;
}

function createWindow(): void {
  const preloadPath = path.join(__dirname, "../preload/preload.js");

  const place = readPlace(PLACE_FILE);
  const main = screen.getPrimaryDisplay();
  const others = screen.getAllDisplays().filter(({ id }) => id !== main.id);
  const { loadTarget, ...options } = resolveWindowConfig({
    preloadPath,
    devServerUrl: DEV_URL,
    place:
      place === null
        ? undefined
        : withinScreens(
            place,
            [main, ...others].map((display) => display.workArea),
          ),
  });

  mainWindow = new BrowserWindow(options);

  installMenu(mainWindow, { canReload: DEV_URL !== undefined });
  installEditMenu(mainWindow);
  const windowId = mainWindow.id;
  const window = mainWindow;
  const guard = createLeaveGuard(window, {
    ask: async (question, signal) => {
      const { response } = await dialog.showMessageBox(window, {
        type: "warning",
        noLink: true,
        signal,
        ...question,
      });
      return response;
    },
    quit: () => app.quit(),
    devUrl: DEV_URL,
  });
  guardsByWindow.set(windowId, guard);
  // A file dropped on a text field asks for a window (file tree, design D19).
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));

  mainWindow.once("ready-to-show", () => {
    // It shows the window as well, so not before.
    if (place?.isMaximized === true) window.maximize();
    window.show();
  });
  window.on("close", () => {
    savePlace(PLACE_FILE, {
      ...window.getNormalBounds(),
      isMaximized: window.isMaximized(),
    });
  });

  if (loadTarget.kind === "url") {
    void mainWindow.loadURL(loadTarget.url);
    mainWindow.webContents.openDevTools({ mode: "detach" });
  } else {
    const indexHtml = path.join(__dirname, "../../dist/renderer/index.html");
    void mainWindow.loadFile(indexHtml);
  }

  // Nobody is left to finish an export, or to cancel it, once the page that
  // started it is gone (large images, design D21). `did-navigate` is Reload.
  const cancelExport = (): void => void figureExports.cancel();
  mainWindow.webContents.on("render-process-gone", cancelExport);
  mainWindow.webContents.on("did-navigate", cancelExport);

  // The next page sends its own folders.
  const page = mainWindow.webContents;
  const watches = createFolderWatches(
    (folder) => {
      if (!page.isDestroyed()) page.send(FOLDER_CHANGED_CHANNEL, folder);
    },
    undefined,
    (folder) =>
      disk.stat(folder).catch((err: unknown) => {
        if (isSilent(err)) throw err;
      }),
  );
  watchesByWindow.set(windowId, watches);
  const stopWatching = (): void => watches.close();
  page.on("render-process-gone", stopWatching);
  page.on("did-navigate", stopWatching);

  mainWindow.on("closed", () => {
    cancelExport();
    stopWatching();
    watchesByWindow.delete(windowId);
    mainWindow = null;
    guardsByWindow.delete(windowId);
    // Elsewhere the app ends with its window.
    if (process.platform === "darwin") {
      installMenuWithoutWindow((command) => {
        // A new window starts with a new figure.
        firstCommand = command === MENU_EVENTS.new ? null : command;
        createWindow();
      });
    }
  });
}

function registerIpc(): void {
  ipcMain.handle(API_CHANNELS.ping, () => Date.now());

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

  ipcMain.handle(API_CHANNELS.openImages, async (event, locate?: string) => {
    const senderWindow = BrowserWindow.fromWebContents(event.sender);
    return pickAndProbeImages({
      parentWindow: senderWindow,
      showOpenDialog: async (parent, options) => {
        const picked =
          parent !== null
            ? await dialog.showOpenDialog(parent, options)
            : await dialog.showOpenDialog(options);
        for (const filePath of picked.filePaths) servers.trust(filePath);
        return picked;
      },
      probe: imageHelper.probe,
      locate,
      disk,
    });
  });

  ipcMain.handle(API_CHANNELS.pickFolder, async (event) => {
    const folder = await pickFolder({
      parentWindow: BrowserWindow.fromWebContents(event.sender),
    });
    if (folder !== null) servers.trust(folder);
    return folder;
  });

  ipcMain.on(API_CHANNELS.trustPath, (_event, filePath: string) => {
    servers.trust(filePath);
  });

  ipcMain.handle(API_CHANNELS.listFolder, async (event, folder: string) => {
    const senderWindow = BrowserWindow.fromWebContents(event.sender);
    // Watched before it is read, so that no change falls between the two.
    if (senderWindow !== null) {
      await watchesByWindow.get(senderWindow.id)?.ready(folder);
    }
    return folders.list(folder);
  });

  ipcMain.handle(API_CHANNELS.missingFolders, (_event, asked: string[]) =>
    folders.missing(asked),
  );

  ipcMain.on(API_CHANNELS.watchFolders, (event, asked: string[]) => {
    const senderWindow = BrowserWindow.fromWebContents(event.sender);
    if (senderWindow === null) return;
    watchesByWindow
      .get(senderWindow.id)
      ?.set(asked.filter((folder) => servers.refused(folder) === null));
  });

  ipcMain.handle(API_CHANNELS.readPaths, (_event, paths: string[]) =>
    readPaths(paths, imageHelper.probe, servers.refused, disk),
  );

  ipcMain.handle(API_CHANNELS.showInFolder, (_event, filePath: string) =>
    showInFolder(filePath, {
      refused: servers.refused,
      disk,
      showItem: (shown) => shell.showItemInFolder(shown),
    }),
  );

  ipcMain.handle(
    API_CHANNELS.syncRecentFolders,
    async (event, stored: string[]) => {
      const senderWindow = BrowserWindow.fromWebContents(event.sender);
      const sync = ++lastFolderSync;
      const recent = await recentFolders(stored, (all) => folders.missing(all));
      // A slow drive can hold an older list up until after a newer one, or
      // until the window is gone.
      if (sync === lastFolderSync && senderWindow?.isDestroyed() === false) {
        installMenu(senderWindow, { recentFolders: recent });
      }
      return recent;
    },
  );

  ipcMain.handle(
    API_CHANNELS.loadWorkingCopy,
    (_event, filePath: string, mime: ImageMime) =>
      loadWorkingCopy(imageHelper, filePath, mime),
  );

  ipcMain.handle(
    API_CHANNELS.loadPreview,
    (_event, filePath: string, mime: ImageMime, maxPx: number) =>
      loadPreview(previewHelper, filePath, mime, maxPx),
  );

  ipcMain.handle(API_CHANNELS.projectSave, (event, input: SaveProjectInput) => {
    const senderWindow = BrowserWindow.fromWebContents(event.sender);
    return saveProject(input, {
      pick: (defaultName) =>
        pickMosaicSavePath({ parentWindow: senderWindow, defaultName }),
      askChanged: (name) =>
        senderWindow === null
          ? Promise.resolve("cancel")
          : promptChangedOnDisk(senderWindow, name),
      disk,
    });
  });

  ipcMain.handle(
    API_CHANNELS.confirmDiscard,
    async (event, docName: string) => {
      const senderWindow = BrowserWindow.fromWebContents(event.sender);
      if (senderWindow === null) return "discard" as DiscardChoice;
      return promptUnsavedChanges(senderWindow, docName);
    },
  );

  ipcMain.handle(
    API_CHANNELS.confirmReload,
    (event, docName: string, hasUnsaved: boolean) => {
      const senderWindow = BrowserWindow.fromWebContents(event.sender);
      if (senderWindow === null) return false;
      return promptReload(senderWindow, docName, hasUnsaved);
    },
  );

  ipcMain.handle(API_CHANNELS.confirmScales, (event, filenames: string[]) => {
    const senderWindow = BrowserWindow.fromWebContents(event.sender);
    if (senderWindow === null) return false;
    return promptScales(senderWindow, filenames);
  });

  ipcMain.on(
    API_CHANNELS.syncTabs,
    (event, tabs: TabSummary[], activeId: string) => {
      const senderWindow = BrowserWindow.fromWebContents(event.sender);
      if (senderWindow === null) return;
      guardsByWindow.get(senderWindow.id)?.setTabs(tabs);
      installMenu(senderWindow, { tabs, activeTabId: activeId });
      if (firstCommand === null) return;
      event.sender.send(MENU_EVENT_CHANNEL, firstCommand);
      firstCommand = null;
    },
  );

  // For what the system draws: the title bar, the menus and the file dialogs.
  ipcMain.on(API_CHANNELS.setTheme, (_event, choice: ThemeChoice) => {
    nativeTheme.themeSource = choice;
  });

  ipcMain.on(API_CHANNELS.requestClose, (event) => {
    const senderWindow = BrowserWindow.fromWebContents(event.sender);
    if (senderWindow === null) return;
    guardsByWindow.get(senderWindow.id)?.leave();
  });

  ipcMain.handle(API_CHANNELS.projectLoad, async (event) => {
    const senderWindow = BrowserWindow.fromWebContents(event.sender);
    const picked = await pickMosaicOpenPath({ parentWindow: senderWindow });
    if (picked.canceled || picked.filePath === undefined) {
      return { ok: false, reason: "canceled" } as const;
    }
    servers.trust(picked.filePath);
    const r = await loadProjectFromPath(
      picked.filePath,
      imageHelper.probe,
      servers.refused,
      disk,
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
      version: r.version,
      file: r.file,
      images: r.images,
      missing: r.missing,
      folders: r.folders,
    } as const;
  });
}

// Each start on Windows is a process of its own, and two of them could save
// over each other. In development the app has the data folder of an installed
// one, and has to start beside it.
const isOnlyCopy = DEV_URL !== undefined || app.requestSingleInstanceLock();
if (!isOnlyCopy) app.quit();

app.on("second-instance", () => {
  if (mainWindow === null) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
});

app
  .whenReady()
  .then(() => {
    if (!isOnlyCopy) return;
    registerIpc();
    createWindow();
    void removeLeftovers(app.getPath("temp"));

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  })
  .catch((err: unknown) => {
    // A synchronous throw during setup would otherwise fail silently. Surface
    // it (log + native dialog) so the user isn't left with a dead app, then
    // quit — there's no recoverable state at this point.
    console.error("Fatal error during startup:", err);
    dialog.showErrorBox("Mosaic Builder failed to start", messageOf(err));
    app.quit();
  });

app.on("before-quit", () => {
  for (const guard of guardsByWindow.values()) guard.quitting();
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
