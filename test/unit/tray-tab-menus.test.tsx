// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { App } from "../../src/renderer/App";
import { initialFigureState } from "../../src/renderer/model/figure-state";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import { toMosaicFile } from "../../src/renderer/model/serialize";
import type {
  DiscardChoice,
  LoadProjectResult,
  MenuEvent,
  MosaicApi,
} from "../../src/preload/api";

// Read once on import, and the keys in the menu are written the Mac's way.
vi.hoisted(() =>
  Object.defineProperty(navigator, "userAgent", { value: "Macintosh" }),
);

const image = (id: string): ImagePoolItem => ({
  id,
  filename: `${id}.png`,
  filePath: `/figs/${id}.png`,
  mime: "image/png",
  width: 200,
  height: 100,
  bitDepth: 8,
});

/** Two rows and columns: an image, a hidden panel, and two empty ones. */
const BLANK = initialFigureState();
const STATE = {
  ...BLANK,
  pool: [image("img1"), image("img2"), image("img3"), image("img4")],
  panels: BLANK.panels.map((p, i) => {
    if (i === 0) {
      return { ...p, imageId: "img1", transform: DEFAULT_TRANSFORM };
    }
    return i === 1 ? { ...p, hidden: true } : p;
  }),
};

function project(filePath: string): LoadProjectResult {
  return {
    ok: true,
    filePath,
    file: toMosaicFile({
      state: STATE,
      canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
      appVersion: "0.0.0",
    }),
    images: STATE.pool.map(({ id, filePath }) => ({
      imageId: id,
      filePath,
      mime: "image/png" as const,
    })),
    missing: [],
  };
}

const saveProject = vi.fn<MosaicApi["saveProject"]>();
const confirmDiscard = vi.fn<MosaicApi["confirmDiscard"]>();
const loadProject = vi.fn<MosaicApi["loadProject"]>();
const scrolledTo = vi.fn<(el: Element) => void>();
let send: (ev: MenuEvent) => Promise<void>;

beforeEach(() => {
  saveProject
    .mockReset()
    .mockResolvedValue({ ok: true, filePath: "/figs/new.mosaic" });
  confirmDiscard.mockReset().mockResolvedValue("cancel");
  loadProject
    .mockReset()
    .mockResolvedValueOnce(project("/figs/a.mosaic"))
    .mockResolvedValueOnce(project("/figs/b.mosaic"));
  scrolledTo.mockReset();
  let sendMenuEvent: ((ev: MenuEvent) => void) | undefined;
  send = (ev) =>
    act(async () => {
      sendMenuEvent?.(ev);
      await new Promise((done) => setTimeout(done, 5));
    });
  const api: Partial<MosaicApi> = {
    onMenuEvent: (cb) => {
      sendMenuEvent = cb;
      return () => {};
    },
    onAppEvent: () => () => {},
    onSelectTab: () => () => {},
    syncTabs: () => {},
    loadProject,
    saveProject,
    confirmDiscard,
    loadWorkingCopy: () =>
      Promise.resolve({
        ok: true,
        copy: {
          width: 20,
          height: 10,
          rgba: new Uint8Array(800),
          stamp: { bytes: 1, mtimeMs: 1 },
        },
      }),
  };
  vi.stubGlobal("api", api);
  vi.stubGlobal("ImageData", class {});
  vi.stubGlobal("createImageBitmap", () =>
    Promise.resolve({ width: 20, height: 10, close: () => {} }),
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  // jsdom doesn't scroll.
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolledTo(this);
  };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
});

/** The document on screen: every open one stays mounted. */
const shown = () =>
  Array.from(document.querySelectorAll<HTMLElement>(".document-view")).find(
    (view) => view.style.display !== "none",
  )!;
const find = (testId: string) =>
  shown().querySelector<HTMLElement>(`[data-testid="${testId}"]`);
const thumb = (id: string) => find(`thumb-${id}`)!;
const isPlaced = (id: string) => find(`thumb-badge-${id}`) !== null;
const isOccupied = (at: string) =>
  find(`panel-${at}`)!.getAttribute("draggable") === "true";
const isArmed = (id: string) =>
  thumb(id).getAttribute("aria-pressed") === "true";
const selected = () =>
  Array.from(
    shown().querySelectorAll<HTMLElement>(
      '[data-mode], [data-testid^="anno-selection-chrome-"]',
    ),
  ).map((el) => el.dataset.testid);

const menu = () => screen.queryByRole("menu");
const items = () => screen.getAllByRole("menuitem").map((el) => el.textContent);
const item = (name: string) => screen.getByRole("menuitem", { name });
const isGray = (name: string) =>
  item(name).getAttribute("aria-disabled") === "true";
/** False when the page has taken the event for itself. */
const rightClick = (el: Element) =>
  fireEvent.contextMenu(el, { button: 2, clientX: 30, clientY: 40 });
function choose(el: Element, name: string): void {
  rightClick(el);
  fireEvent.click(item(name));
}

describe("the menu of a tray image", () => {
  beforeEach(async () => {
    render(<App />);
    await send("menu:open");
  });

  it("opens on a thumbnail only, and arms and disarms nothing", () => {
    expect(rightClick(find("add-images")!)).toBe(true);
    expect(menu()).toBeNull();
    fireEvent.click(thumb("img2"));
    expect(rightClick(thumb("img3"))).toBe(false);
    expect(items()).toEqual(["Place in first empty panel", "Remove from tray"]);
    expect([isArmed("img2"), isArmed("img3")]).toEqual([true, false]);
    rightClick(thumb("img1"));
    expect(items()).toEqual(["Show in figure", "Remove from panel"]);
  });

  it("places in the first empty panel that isn't hidden, while there is one", () => {
    choose(thumb("img2"), "Place in first empty panel");
    expect(isPlaced("img2")).toBe(true);
    expect(["0-1", "1-0", "1-1"].map(isOccupied)).toEqual([false, true, false]);
    choose(thumb("img3"), "Place in first empty panel");
    rightClick(thumb("img4"));
    expect(isGray("Place in first empty panel")).toBe(true);
    expect(isGray("Remove from tray")).toBe(false);
  });

  it("removes from the tray, and from the panel back into the tray", () => {
    choose(thumb("img2"), "Remove from tray");
    expect(find("thumb-img2")).toBeNull();
    choose(thumb("img1"), "Remove from panel");
    expect(isPlaced("img1")).toBe(false);
  });

  it("Show in figure selects the panel alone and scrolls to it, in this tab", async () => {
    await send("menu:open");
    const letter = `letter:${STATE.panels[2]!.id}`;
    // jsdom has no PointerEvent, and its stand-in no button.
    fireEvent(
      find(`anno-hit-${letter}`)!,
      new MouseEvent("pointerdown", { bubbles: true }),
    );
    expect(selected()).toEqual([`anno-selection-chrome-${letter}`]);
    choose(thumb("img1"), "Show in figure");
    expect(selected()).toEqual(["panel-0-0"]);
    expect(scrolledTo.mock.calls).toEqual([[find("panel-0-0")]]);
  });

  it("Show in figure leaves Frame mode only for another image", async () => {
    choose(thumb("img2"), "Place in first empty panel");
    await act(async () => {
      await new Promise((done) => setTimeout(done, 5));
    });
    fireEvent.doubleClick(find("panel-1-0")!);
    choose(thumb("img2"), "Show in figure");
    expect(find("frame-chrome")).not.toBeNull();
    choose(thumb("img1"), "Show in figure");
    expect(find("frame-chrome")).toBeNull();
    expect(selected()).toEqual(["panel-0-0"]);
  });

  it("Shift+F10 on a focused thumbnail opens its own menu", () => {
    fireEvent.click(find("panel-0-0")!);
    fireEvent.keyDown(thumb("img2"), { key: "F10", shiftKey: true });
    expect(items()).toContain("Remove from tray");
  });
});

describe("the menu of a tab", () => {
  const tab = (name: RegExp) => screen.getByRole("tab", { name });
  const tabNames = () =>
    screen.getAllByRole("tab").map((t) => t.textContent!.replace("•", ""));
  const activeTab = () =>
    screen.getByRole("tab", { selected: true }).textContent;

  /** a.mosaic with an unsaved change in the background, b.mosaic in front. */
  beforeEach(async () => {
    render(<App />);
    await send("menu:open");
    choose(thumb("img2"), "Remove from tray");
    await send("menu:open");
  });

  it("opens without switching, with the keys on the active tab only", () => {
    expect(rightClick(tab(/a\.mosaic/))).toBe(false);
    expect(items()).toEqual(["Save", "Save As…", "Close", "Close others"]);
    expect(activeTab()).toBe("b.mosaic");
    rightClick(screen.getByLabelText("Close b.mosaic"));
    expect(items()).toEqual([
      "Save⌘S",
      "Save As…⇧⌘S",
      "Close⌘W",
      "Close others",
    ]);
  });

  it("saves the clicked tab in the background", async () => {
    choose(tab(/a\.mosaic/), "Save");
    await act(async () => {});
    expect(saveProject).toHaveBeenCalledOnce();
    expect(saveProject.mock.calls[0]![0].filePath).toBe("/figs/a.mosaic");
    expect(tabNames()).toEqual(["new.mosaic", "b.mosaic"]);
    expect(activeTab()).toBe("b.mosaic");
  });

  it("asks where to save for Save As, and for a tab without a file", async () => {
    choose(tab(/a\.mosaic/), "Save As…");
    await act(async () => {});
    fireEvent.click(screen.getByLabelText("New tab"));
    fireEvent.click(tab(/b\.mosaic/));
    choose(tab(/Untitled/), "Save");
    await act(async () => {});
    const asked = saveProject.mock.calls.map(([input]) => [
      input.defaultName,
      input.filePath,
    ]);
    expect(asked).toEqual([
      ["a.mosaic", undefined],
      ["Untitled.mosaic", undefined],
    ]);
  });

  it("closes the clicked tab, or the others", async () => {
    await send("menu:new");
    choose(tab(/b\.mosaic/), "Close");
    await act(async () => {});
    expect(tabNames()).toEqual(["a.mosaic", "Untitled"]);
    choose(tab(/a\.mosaic/), "Close others");
    await act(async () => {});
    expect(tabNames()).toEqual(["a.mosaic"]);
    expect(activeTab()).toContain("a.mosaic");
    rightClick(tab(/a\.mosaic/));
    expect(isGray("Close others")).toBe(true);
  });

  it("closes when the tabs are switched, which its own keys don't do", async () => {
    rightClick(tab(/a\.mosaic/));
    fireEvent.keyDown(menu()!, { key: "Tab", ctrlKey: true });
    expect(activeTab()).toBe("b.mosaic");
    expect(menu()).not.toBeNull();
    await send("menu:next-tab");
    expect(menu()).toBeNull();
  });

  it("closes when its tab is gone", async () => {
    let answer: (choice: DiscardChoice) => void = () => {};
    confirmDiscard.mockReturnValue(new Promise((done) => (answer = done)));
    fireEvent.click(screen.getByLabelText("Close a.mosaic"));
    rightClick(tab(/a\.mosaic/));
    expect(menu()).not.toBeNull();
    await act(() => Promise.resolve(answer("discard")));
    expect(tabNames()).toEqual(["b.mosaic"]);
    expect(menu()).toBeNull();
  });
});
