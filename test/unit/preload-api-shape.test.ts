import { describe, it, expect } from "vitest";
import { API_CHANNELS, type MosaicApi } from "../../src/preload/api";

describe("preload API contract", () => {
  it("declares stable channel names", () => {
    expect(API_CHANNELS.ping).toBe("mosaic:ping");
    expect(API_CHANNELS.exportPng).toBe("mosaic:export-png");
    expect(API_CHANNELS.exportJpeg).toBe("mosaic:export-jpeg");
    expect(API_CHANNELS.exportTiff).toBe("mosaic:export-tiff");
    expect(API_CHANNELS.exportPdf).toBe("mosaic:export-pdf");
    expect(API_CHANNELS.startExport).toBe("mosaic:start-export");
    expect(API_CHANNELS.addExportOverlay).toBe("mosaic:add-export-overlay");
    expect(API_CHANNELS.finishExport).toBe("mosaic:finish-export");
    expect(API_CHANNELS.cancelExport).toBe("mosaic:cancel-export");
    expect(API_CHANNELS.openImages).toBe("mosaic:open-images");
    expect(API_CHANNELS.loadWorkingCopy).toBe("mosaic:load-working-copy");
    expect(API_CHANNELS.projectSave).toBe("mosaic:project-save");
    expect(API_CHANNELS.projectLoad).toBe("mosaic:project-load");
  });

  it("export channels are string-typed", () => {
    expect(typeof API_CHANNELS.exportJpeg).toBe("string");
    expect(typeof API_CHANNELS.exportTiff).toBe("string");
    expect(typeof API_CHANNELS.exportPdf).toBe("string");
  });

  it("MosaicApi shape", () => {
    const fake: MosaicApi = {
      ping: () => Promise.resolve(123),
      exportPng: () =>
        Promise.resolve({ ok: true, filePath: "/tmp/x.png", bytesWritten: 0 }),
      exportJpeg: () =>
        Promise.resolve({ ok: true, filePath: "/tmp/x.jpg", bytesWritten: 0 }),
      exportTiff: () =>
        Promise.resolve({ ok: true, filePath: "/tmp/x.tif", bytesWritten: 0 }),
      exportPdf: () =>
        Promise.resolve({ ok: true, filePath: "/tmp/x.pdf", bytesWritten: 0 }),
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
    expect(typeof fake.exportPng).toBe("function");
    expect(typeof fake.exportJpeg).toBe("function");
    expect(typeof fake.exportTiff).toBe("function");
    expect(typeof fake.exportPdf).toBe("function");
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
