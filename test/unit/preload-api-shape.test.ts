import { describe, it, expect } from "vitest";
import { API_CHANNELS, type MosaicApi } from "../../src/preload/api";

describe("preload API contract", () => {
  it("declares stable channel names", () => {
    expect(API_CHANNELS.ping).toBe("mosaic:ping");
    expect(API_CHANNELS.startExport).toBe("mosaic:start-export");
    expect(API_CHANNELS.addExportOverlay).toBe("mosaic:add-export-overlay");
    expect(API_CHANNELS.finishExport).toBe("mosaic:finish-export");
    expect(API_CHANNELS.cancelExport).toBe("mosaic:cancel-export");
    expect(API_CHANNELS.openImages).toBe("mosaic:open-images");
    expect(API_CHANNELS.loadWorkingCopy).toBe("mosaic:load-working-copy");
    expect(API_CHANNELS.projectSave).toBe("mosaic:project-save");
    expect(API_CHANNELS.projectLoad).toBe("mosaic:project-load");
  });

  it("MosaicApi shape", () => {
    const fake: MosaicApi = {
      ping: () => Promise.resolve(123),
      startExport: () => Promise.resolve({ ok: true, exportId: "1" }),
      addExportOverlay: () => Promise.resolve(true),
      finishExport: () =>
        Promise.resolve({ ok: true, filePath: "/tmp/x.png", bytesWritten: 0 }),
      cancelExport: () => {},
      onExportProgress: () => () => {},
      openImages: () => Promise.resolve({ canceled: true }),
      loadWorkingCopy: () =>
        Promise.resolve({ ok: false, reason: "missing", message: "" }),
      saveProject: () =>
        Promise.resolve({ ok: true, filePath: "/tmp/x.mosaic" }),
      loadProject: () => Promise.resolve({ ok: false, reason: "canceled" }),
      onMenuEvent: () => () => {},
      confirmDiscard: () => Promise.resolve("cancel"),
      syncTabs: () => {},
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
    expect(typeof fake.saveProject).toBe("function");
    expect(typeof fake.loadProject).toBe("function");
  });
});
