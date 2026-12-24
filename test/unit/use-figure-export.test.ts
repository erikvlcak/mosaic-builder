// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type {
  ExportProgress,
  ExportRequest,
  ExportResult,
  MosaicApi,
  StartExportResult,
} from "../../src/preload/api";
import { DEFAULT_EXPORT_SETTINGS } from "../../src/renderer/export/export-options";
import * as overlay from "../../src/renderer/export/overlay-tiles";
import { useFigureExport } from "../../src/renderer/hooks/useFigureExport";
import { DEFAULT_GLOBAL_STYLE } from "../../src/renderer/model/global-style";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import type { Figure } from "../../src/renderer/model/types";

const STAMP = { bytes: 10, mtimeMs: 20 };

function image(id: string, side = 100): ImagePoolItem {
  return {
    id,
    filename: `${id}.tif`,
    filePath: `/pics/${id}.tif`,
    mime: "image/tiff",
    width: side,
    height: side,
    bitDepth: 16,
  };
}

/** Image `a` is placed, `tray` is not. */
const FIGURE: Figure = {
  canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
  grid: { rows: 1, cols: 1, gutterPx: 0, gutterColor: "#FFFFFF" },
  panels: [
    {
      panelId: "p1",
      row: 0,
      col: 0,
      kind: "image",
      imageId: "a",
      transform: DEFAULT_TRANSFORM,
    },
  ],
  annotations: [],
  globalStyle: DEFAULT_GLOBAL_STYLE,
};

let start: (request: ExportRequest) => Promise<StartExportResult>;
let finish: () => Promise<ExportResult>;
let sayProgress: (progress: ExportProgress) => void;
const cancelExport = vi.fn();
const push = vi.fn();
const onMissing = vi.fn();
const onChanged = vi.fn();
let requests: ExportRequest[];

beforeEach(() => {
  vi.clearAllMocks();
  requests = [];
  start = () => Promise.resolve({ ok: true });
  finish = () =>
    Promise.resolve({
      ok: true,
      filePath: "/Users/erik/figures/panel.png",
      bytesWritten: 100,
    });
  const api: Partial<MosaicApi> = {
    startExport: (request) => {
      requests.push(request);
      return start(request);
    },
    addExportOverlay: () => Promise.resolve(true),
    finishExport: () => finish(),
    cancelExport,
    onExportProgress: (handler) => {
      sayProgress = handler;
      return () => {
        sayProgress = () => {};
      };
    },
  };
  vi.stubGlobal("api", api);
  vi.spyOn(overlay, "sendOverlay").mockResolvedValue();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type Params = Parameters<typeof useFigureExport>[0];

function setUp(change: Partial<Params> = {}, side = 100) {
  const poolList = [image("a", side), image("tray", 50_000)];
  const { result, unmount } = renderHook(() =>
    useFigureExport({
      figure: FIGURE,
      pool: new Map(poolList.map((item) => [item.id, item])),
      poolList,
      rows: 1,
      cols: 1,
      gutterPx: 0,
      settings: DEFAULT_EXPORT_SETTINGS,
      imageStatus: new Map(),
      stamps: new Map([["a", STAMP]]),
      pushToast: push,
      onMissing,
      onChanged,
      ...change,
    }),
  );
  return { result, unmount };
}

const toasts = () =>
  push.mock.calls.map(([t]) => t as { kind: string; message: string });

describe("useFigureExport", () => {
  it("sends the placed originals and names the saved file", async () => {
    const { result } = setUp();
    await act(() => result.current.run("png"));
    const { layout, exportId, ...request } = requests[0]!;
    expect(exportId).not.toBe("");
    expect(request).toEqual({
      format: "png",
      depth: 8,
      quality: 92,
      originals: [
        {
          imageId: "a",
          filePath: "/pics/a.tif",
          mime: "image/tiff",
          width: 100,
          height: 100,
          stamp: STAMP,
        },
      ],
      defaultName: "mosaic-figure.png",
    });
    expect([layout.width, layout.height]).toEqual([800, 600]);
    expect(layout.panels).toHaveLength(1);
    expect(toasts()).toEqual([{ kind: "success", message: "Saved panel.png" }]);
    expect(result.current.status).toEqual({ kind: "idle" });
  });

  it("uses the tab's depth for PNG and TIFF only, and its quality for JPEG", async () => {
    const settings = {
      jpegQuality: 0.7,
      depth: 16,
      fullTiff: false,
    } as const;
    const { result } = setUp({ settings });
    for (const format of ["png", "tiff", "jpeg", "pdf"] as const) {
      await act(() => result.current.run(format));
    }
    expect(requests.map((r) => r.depth)).toEqual([16, 16, 8, 8]);
    expect(requests[2]!.quality).toBe(70);
  });

  it("says that a large figure was scaled down, and to what (B7)", async () => {
    // 30,000 px in a 600 px high canvas: 40,000 × 30,000 px in full.
    const { result } = setUp({}, 30_000);
    await act(() => result.current.run("png"));
    expect(requests[0]!.layout).toMatchObject({ width: 18903, height: 14177 });
    expect(toasts()[0]!.message).toBe(
      "Saved panel.png, scaled down to 18,903 × 14,177 px.",
    );
  });

  it("writes only a TIFF at full resolution, without that message (B8)", async () => {
    const settings = { ...DEFAULT_EXPORT_SETTINGS, fullTiff: true };
    const { result } = setUp({ settings }, 30_000);
    await act(() => result.current.run("tiff"));
    await act(() => result.current.run("png"));
    expect(requests.map((r) => r.layout.width)).toEqual([40000, 18903]);
    expect(toasts()[0]!.message).toBe("Saved panel.png");
  });

  it("shows the progress of its own export (B14)", async () => {
    let end: (r: ExportResult) => void = () => {};
    finish = () =>
      new Promise((resolve) => {
        end = resolve;
      });
    const { result } = setUp();
    let run: Promise<void> = Promise.resolve();
    await act(async () => {
      run = result.current.run("tiff");
      await new Promise((resolve) => setImmediate(resolve));
    });
    expect(result.current.status).toMatchObject({ format: "TIFF", share: 0 });
    const { exportId } = requests[0]!;
    act(() => sayProgress({ exportId, share: 0.45 }));
    act(() => sayProgress({ exportId: "of another tab", share: 0.9 }));
    expect(result.current.status).toMatchObject({ share: 0.45 });

    // The native menu has no disabled state.
    await act(() => result.current.run("png"));
    expect(requests).toHaveLength(1);
    expect(toasts()).toEqual([
      { kind: "info", message: "Another export is still running." },
    ]);
    expect(result.current.status).toMatchObject({ share: 0.45 });

    result.current.cancel();
    expect(cancelExport).toHaveBeenCalledWith(exportId);
    await act(async () => {
      end({ ok: false, reason: "canceled" });
      await run;
    });
    expect(toasts()).toHaveLength(1);
    expect(result.current.status).toEqual({ kind: "idle" });
  });

  it("is idle again after Cancel, also while nothing on top is left to send (B14)", async () => {
    vi.mocked(overlay.sendOverlay).mockImplementation(
      async (_figure, _pool, _size, _send, isCanceled) => {
        while (isCanceled?.() !== true) {
          await new Promise((resolve) => setImmediate(resolve));
        }
      },
    );
    finish = () => Promise.resolve({ ok: false, reason: "canceled" });
    const { result } = setUp();
    let run: Promise<void> = Promise.resolve();
    await act(async () => {
      run = result.current.run("tiff");
      await new Promise((resolve) => setImmediate(resolve));
    });
    expect(result.current.status).toMatchObject({ share: 0 });
    await act(async () => {
      result.current.cancel();
      await run;
    });
    expect(result.current.status).toEqual({ kind: "idle" });
    expect(push).not.toHaveBeenCalled();
  });

  it("says that another tab's export is still running (B20)", async () => {
    start = () => Promise.resolve({ ok: false, reason: "busy" });
    const { result } = setUp();
    await act(() => result.current.run("png"));
    expect(toasts()).toEqual([
      { kind: "info", message: "Another export is still running." },
    ]);
  });

  it("stays silent when the save dialog is cancelled (B-keep11)", async () => {
    start = () => Promise.resolve({ ok: false, reason: "canceled" });
    const { result } = setUp();
    await act(() => result.current.run("png"));
    expect(push).not.toHaveBeenCalled();
    expect(result.current.status).toEqual({ kind: "idle" });
  });

  it("cancels its export as soon as the tab closes, while main still checks the originals (B20)", async () => {
    let answer: (r: StartExportResult) => void = () => {};
    start = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    const { result, unmount } = setUp();
    const run = result.current.run("png");
    unmount();
    expect(cancelExport).toHaveBeenCalledWith(requests[0]!.exportId);
    answer({ ok: false, reason: "canceled" });
    await run;
    expect(push).not.toHaveBeenCalled();
  });

  it.each<[string, () => void, string]>([
    [
      "main's reason",
      () => {
        finish = () =>
          Promise.resolve({
            ok: false,
            reason: "failed",
            message: "the disk is full",
          });
      },
      "PNG export failed: the disk is full",
    ],
    [
      "an error on this side, which also ends the export",
      () => {
        vi.mocked(overlay.sendOverlay).mockRejectedValue(
          new Error("no canvas"),
        );
      },
      "PNG export failed: no canvas",
    ],
  ])("reports %s", async (_name, arrange, message) => {
    arrange();
    const { result } = setUp();
    await act(() => result.current.run("png"));
    expect(toasts()).toEqual([{ kind: "error", message }]);
    expect(result.current.status).toEqual({ kind: "idle" });
  });

  it("ends the export in main when drawing the annotations fails", async () => {
    vi.mocked(overlay.sendOverlay).mockRejectedValue(new Error("no canvas"));
    const { result } = setUp();
    await act(() => result.current.run("png"));
    expect(cancelExport).toHaveBeenCalledWith(requests[0]!.exportId);
  });
});

describe("useFigureExport: originals", () => {
  it("stops for a file that main finds missing (B12)", async () => {
    start = () =>
      Promise.resolve({
        ok: false,
        reason: "originals",
        missing: ["a"],
        changed: [],
      });
    const { result } = setUp();
    await act(() => result.current.run("png"));
    expect(toasts()).toEqual([
      { kind: "error", message: "Export stopped: a.tif is missing." },
    ]);
    expect(onMissing).toHaveBeenCalledWith([image("a")]);
  });

  const RELOADED =
    "a.tif changed on disk since you added it. It has been reloaded. Check the figure, then export again.";
  it.each([
    ["the same size", { width: 100, height: 100 }, RELOADED],
    [
      "another size",
      { width: 100, height: 90 },
      `${RELOADED} Its size in pixels is different, so check the crop and scale bar.`,
    ],
    [
      "nothing readable",
      null,
      "a.tif changed on disk since you added it and can't be read any more.",
    ],
  ])("stops for a changed file with %s (B13)", async (_name, dims, message) => {
    const header = dims && { ...dims, bitDepth: 16 as const, pages: 1 };
    const changed = [{ imageId: "a", header }];
    start = () =>
      Promise.resolve({
        ok: false,
        reason: "originals",
        missing: [],
        changed,
      });
    const { result } = setUp();
    await act(() => result.current.run("png"));
    expect(toasts()).toEqual([{ kind: "error", message }]);
    expect(onChanged).toHaveBeenCalledWith(changed);
  });

  it.each([
    ["missing", "Export stopped: a.tif is missing."],
    ["unreadable", "Export stopped: a.tif can't be read."],
    ["loading", "a.tif is still loading."],
  ] as const)(
    "doesn't ask main while a placed image is %s",
    async (status, message) => {
      const { result } = setUp({
        imageStatus: new Map([["a", status]]),
        stamps: new Map(),
      });
      await act(() => result.current.run("png"));
      expect(requests).toHaveLength(0);
      expect(toasts().map((t) => t.message)).toEqual([message]);
      expect(onMissing).toHaveBeenCalledTimes(status === "missing" ? 1 : 0);
    },
  );
});
