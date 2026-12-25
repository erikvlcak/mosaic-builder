// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import {
  routeDocumentMenuEvent,
  useMenuEvents,
} from "../../src/renderer/hooks/useMenuEvents";

describe("useMenuEvents", () => {
  it("keeps tab events in the shell and hands every other event to the active document (B11, B13, B15, B16)", () => {
    let listener: ((ev: string) => void) | undefined;
    const unsubscribe = vi.fn();
    // Simulate the preload-injected window.api shape, restricted to what the
    // hook touches (just `onMenuEvent`).
    (
      globalThis as unknown as {
        api: { onMenuEvent: (cb: (ev: string) => void) => () => void };
      }
    ).api = {
      onMenuEvent: (cb) => {
        listener = cb;
        return unsubscribe;
      },
    };
    const handlers = {
      onNew: vi.fn(),
      onOpen: vi.fn(),
      onCloseTab: vi.fn(),
      onNextTab: vi.fn(),
      onPrevTab: vi.fn(),
      onClearRecentFolders: vi.fn(),
      onDocumentEvent: vi.fn<(ev: string) => void>(),
    };
    const { unmount } = renderHook(() => useMenuEvents(handlers));
    listener?.("menu:new");
    listener?.("menu:close-tab");
    listener?.("menu:next-tab");
    listener?.("menu:prev-tab");
    listener?.("menu:clear-recent-folders");
    listener?.("menu:save");
    listener?.("menu:undo");
    expect(handlers.onNew).toHaveBeenCalledTimes(1);
    expect(handlers.onCloseTab).toHaveBeenCalledTimes(1);
    expect(handlers.onNextTab).toHaveBeenCalledTimes(1);
    expect(handlers.onPrevTab).toHaveBeenCalledTimes(1);
    expect(handlers.onClearRecentFolders).toHaveBeenCalledTimes(1);
    expect(handlers.onDocumentEvent.mock.calls.map((c) => c[0])).toEqual([
      "menu:save",
      "menu:undo",
    ]);
    unmount();
    expect(unsubscribe).toHaveBeenCalled();
  });
});

describe("routeDocumentMenuEvent", () => {
  it("maps each document menu event to its handler (B15)", () => {
    const h = {
      onOpenFolder: vi.fn(),
      onSave: vi.fn(),
      onSaveAs: vi.fn(),
      onExportPng: vi.fn(),
      onExportJpeg: vi.fn(),
      onExportTiff: vi.fn(),
      onExportPdf: vi.fn(),
      onUndo: vi.fn(),
      onRedo: vi.fn(),
      onZoomIn: vi.fn(),
      onZoomOut: vi.fn(),
      onZoomFit: vi.fn(),
      onZoomActual: vi.fn(),
    };
    routeDocumentMenuEvent("menu:open-folder", h);
    routeDocumentMenuEvent("menu:save", h);
    routeDocumentMenuEvent("menu:undo", h);
    routeDocumentMenuEvent("menu:zoom-in", h);
    routeDocumentMenuEvent("menu:zoom-fit", h);
    expect(h.onOpenFolder).toHaveBeenCalledTimes(1);
    expect(h.onSave).toHaveBeenCalledTimes(1);
    expect(h.onUndo).toHaveBeenCalledTimes(1);
    expect(h.onZoomIn).toHaveBeenCalledTimes(1);
    expect(h.onZoomFit).toHaveBeenCalledTimes(1);
  });
});
