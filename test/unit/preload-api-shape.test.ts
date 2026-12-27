import { describe, it, expect } from "vitest";
import {
  API_CHANNELS,
  MENU_EVENT_CHANNEL,
  type MosaicApi,
} from "../../src/preload/api";

describe("preload API contract", () => {
  it("declares stable channel names", () => {
    expect(API_CHANNELS.ping).toBe("mosaic:ping");
    expect(API_CHANNELS.startExport).toBe("mosaic:start-export");
    expect(API_CHANNELS.addExportOverlay).toBe("mosaic:add-export-overlay");
    expect(API_CHANNELS.finishExport).toBe("mosaic:finish-export");
    expect(API_CHANNELS.cancelExport).toBe("mosaic:cancel-export");
    expect(API_CHANNELS.openImages).toBe("mosaic:open-images");
    expect(API_CHANNELS.pickFolder).toBe("mosaic:pick-folder");
    expect(API_CHANNELS.listFolder).toBe("mosaic:list-folder");
    expect(API_CHANNELS.missingFolders).toBe("mosaic:missing-folders");
    expect(API_CHANNELS.watchFolders).toBe("mosaic:watch-folders");
    expect(API_CHANNELS.readPaths).toBe("mosaic:read-paths");
    expect(API_CHANNELS.showInFolder).toBe("mosaic:show-in-folder");
    expect(API_CHANNELS.syncRecentFolders).toBe("mosaic:sync-recent-folders");
    expect(API_CHANNELS.loadWorkingCopy).toBe("mosaic:load-working-copy");
    expect(API_CHANNELS.loadPreview).toBe("mosaic:load-preview");
    expect(API_CHANNELS.projectSave).toBe("mosaic:project-save");
    expect(API_CHANNELS.projectLoad).toBe("mosaic:project-load");
    expect(MENU_EVENT_CHANNEL).toBe("menu:event");
  });

  it("MosaicApi shape", () => {
    const fake: MosaicApi = {
      ping: () => Promise.resolve(123),
      startExport: () => Promise.resolve({ ok: true }),
      addExportOverlay: () => Promise.resolve(true),
      finishExport: () =>
        Promise.resolve({
          ok: true,
          filePath: "/tmp/x.png",
          version: "v1",
          bytesWritten: 0,
        }),
      cancelExport: () => {},
      onExportProgress: () => () => {},
      openImages: () => Promise.resolve({ canceled: true }),
      pickFolder: () => Promise.resolve(null),
      listFolder: () => Promise.resolve({ ok: true, entries: [] }),
      missingFolders: () => Promise.resolve([]),
      watchFolders: () => {},
      onFolderChanged: () => () => {},
      readPaths: () => Promise.resolve({ folders: [], files: [], refused: [] }),
      pathOfFile: () => "",
      showInFolder: () => Promise.resolve(null),
      syncRecentFolders: () => Promise.resolve([]),
      onOpenRecentFolder: () => () => {},
      loadWorkingCopy: () =>
        Promise.resolve({ ok: false, reason: "missing", message: "" }),
      loadPreview: () =>
        Promise.resolve({ ok: false, reason: "missing", message: "" }),
      saveProject: () =>
        Promise.resolve({ ok: true, filePath: "/tmp/x.mosaic", version: "v1" }),
      loadProject: () => Promise.resolve({ ok: false, reason: "canceled" }),
      onMenuEvent: () => () => {},
      confirmDiscard: () => Promise.resolve("cancel"),
      confirmReload: () => Promise.resolve(false),
      confirmScales: () => Promise.resolve(false),
      syncTabs: () => {},
      setTheme: () => {},
      requestClose: () => {},
      onAppEvent: () => () => {},
      onSelectTab: () => () => {},
    };
    expect(typeof fake.ping).toBe("function");
    expect(typeof fake.startExport).toBe("function");
    expect(typeof fake.addExportOverlay).toBe("function");
    expect(typeof fake.finishExport).toBe("function");
    expect(typeof fake.cancelExport).toBe("function");
    expect(typeof fake.onExportProgress).toBe("function");
    expect(typeof fake.openImages).toBe("function");
    expect(typeof fake.loadWorkingCopy).toBe("function");
    expect(typeof fake.loadPreview).toBe("function");
    expect(typeof fake.saveProject).toBe("function");
    expect(typeof fake.loadProject).toBe("function");
  });
});
