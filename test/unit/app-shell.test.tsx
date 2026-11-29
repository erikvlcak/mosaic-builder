// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { App } from "../../src/renderer/App";
import type { LoadProjectResult, MosaicApi } from "../../src/preload/api";

// The load itself stays in flight, so a test sees the tab as it is before
// the project lands.
vi.mock("../../src/renderer/state/load-project", () => ({
  applyLoadedProject: () => new Promise(() => {}),
}));

let menuListener: ((ev: string) => void) | undefined;

beforeEach(() => {
  menuListener = undefined;
  const api: Partial<MosaicApi> = {
    onMenuEvent: (cb) => {
      menuListener = cb as (ev: string) => void;
      return () => {};
    },
    onAppEvent: () => () => {},
    onSelectTab: () => () => {},
    syncTabs: vi.fn(),
    confirmDiscard: vi.fn(() => Promise.resolve("cancel" as const)),
    loadProject: vi.fn(() =>
      Promise.resolve({ ok: false, reason: "canceled" } as const),
    ),
    requestClose: vi.fn(),
  };
  (globalThis as unknown as { api: Partial<MosaicApi> }).api = api;
  globalThis.ResizeObserver ??= class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  } as unknown as typeof ResizeObserver;
});

describe("App shell", () => {
  it("renders one Untitled tab, and New adds an active Untitled 2 with the window titled after it (B11, B18)", () => {
    render(<App />);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Untitled",
    ]);
    expect(document.title).toBe("Untitled");
    act(() => menuListener?.("menu:new"));
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["Untitled", "Untitled 2"]);
    expect(tabs[1]!.getAttribute("aria-selected")).toBe("true");
    expect(document.title).toBe("Untitled 2");
    // Only the active document fills the top bar.
    expect(screen.getAllByTestId("doc-name").map((n) => n.textContent)).toEqual(
      ["Untitled 2"],
    );
    fireEvent.click(tabs[0]!);
    expect(screen.getByTestId("doc-name").textContent).toBe("Untitled");
  });

  it("Ctrl+Tab cycles the tabs and ⌘W closes the active one; the last close leaves a fresh Untitled (B13, B16)", async () => {
    render(<App />);
    act(() => menuListener?.("menu:new"));
    const selected = () =>
      screen
        .getAllByRole("tab")
        .find((t) => t.getAttribute("aria-selected") === "true")?.textContent;
    expect(selected()).toBe("Untitled 2");
    fireEvent.keyDown(window, { key: "Tab", code: "Tab", ctrlKey: true });
    expect(selected()).toBe("Untitled");
    await act(async () => {
      menuListener?.("menu:close-tab");
      // closeTab is async even when nothing needs asking.
      await Promise.resolve();
    });
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Untitled 2",
    ]);
    await act(async () => {
      menuListener?.("menu:close-tab");
      // closeTab is async even when nothing needs asking.
      await Promise.resolve();
    });
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Untitled",
    ]);
  });

  it("a tab opened from a file is named after it at once, and opening that file again switches to it (B12)", async () => {
    const loaded: LoadProjectResult = {
      ok: true,
      filePath: "/figs/a.mosaic",
      file: {} as Extract<LoadProjectResult, { ok: true }>["file"],
      images: [],
      missing: [],
    };
    (globalThis as unknown as { api: Partial<MosaicApi> }).api.loadProject =
      vi.fn(() => Promise.resolve(loaded));
    render(<App />);
    act(() => menuListener?.("menu:new"));
    // An edited tab 2 ("•"), so Open adds a third tab rather than loading
    // into the active one.
    fireEvent.change(screen.getAllByRole("spinbutton")[0]!, {
      target: { value: "3" },
    });
    await act(async () => {
      menuListener?.("menu:open");
      await Promise.resolve();
    });
    const titles = () => screen.getAllByRole("tab").map((t) => t.textContent);
    expect(titles()).toEqual(["Untitled", "Untitled 2•", "a.mosaic"]);
    fireEvent.click(screen.getAllByRole("tab")[0]!);
    await act(async () => {
      menuListener?.("menu:open");
      await Promise.resolve();
    });
    expect(titles()).toEqual(["Untitled", "Untitled 2•", "a.mosaic"]);
    expect(
      screen
        .getAllByRole("tab")
        .find((t) => t.getAttribute("aria-selected") === "true")?.textContent,
    ).toBe("a.mosaic");
  });

  it("Save writes to a saved tab's own path, and a cancelled Save As keeps the tab's path and title (D12, D14)", async () => {
    const saveProject = vi.fn<MosaicApi["saveProject"]>(() =>
      Promise.resolve({ ok: true, filePath: "/figs/a.mosaic" } as const),
    );
    (globalThis as unknown as { api: Partial<MosaicApi> }).api.saveProject =
      saveProject;
    render(<App />);
    const titles = () => screen.getAllByRole("tab").map((t) => t.textContent);
    await act(async () => {
      menuListener?.("menu:save");
      await Promise.resolve();
    });
    expect(saveProject.mock.calls[0]![0].filePath).toBeUndefined();
    expect(titles()).toEqual(["a.mosaic"]);

    await act(async () => {
      menuListener?.("menu:save");
      await Promise.resolve();
    });
    expect(saveProject.mock.calls[1]![0].filePath).toBe("/figs/a.mosaic");

    saveProject.mockResolvedValueOnce({ ok: false, reason: "canceled" });
    await act(async () => {
      menuListener?.("menu:save-as");
      await Promise.resolve();
    });
    expect(saveProject.mock.calls[2]![0].filePath).toBeUndefined();
    expect(titles()).toEqual(["a.mosaic"]);

    // The tab still owns the file, so opening it again switches, not duplicates.
    const loaded: LoadProjectResult = {
      ok: true,
      filePath: "/figs/a.mosaic",
      file: {} as Extract<LoadProjectResult, { ok: true }>["file"],
      images: [],
      missing: [],
    };
    (globalThis as unknown as { api: Partial<MosaicApi> }).api.loadProject =
      vi.fn(() => Promise.resolve(loaded));
    await act(async () => {
      menuListener?.("menu:open");
      await Promise.resolve();
    });
    expect(titles()).toEqual(["a.mosaic"]);
  });
});
