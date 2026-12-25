import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import type { FolderEntry, MenuEvent, MosaicApi } from "../../src/preload/api";
import { basename } from "../../src/renderer/basename";
import { App } from "../../src/renderer/App";
import type { FigureState } from "../../src/renderer/model/figure-state";
import { toMosaicFile } from "../../src/renderer/model/serialize";
import type { LoadedProject } from "../../src/renderer/tabs/useTabs";
import { CANVAS } from "./figures";

/**
 * Stands in for what `App` needs and jsdom doesn't have, during each test of a
 * file or a `describe` block. Afterwards it undoes every stub and spy, also
 * those of the test itself.
 */
export function stubBrowser(): void {
  beforeEach(() => {
    vi.stubGlobal("ImageData", class {});
    vi.stubGlobal("createImageBitmap", () =>
      Promise.resolve({ width: 20, height: 10, close: () => {} }),
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    vi.stubGlobal(
      "PointerEvent",
      class extends MouseEvent {
        pointerId = 1;
      },
    );
    Object.assign(Element.prototype, {
      setPointerCapture: () => {},
      hasPointerCapture: () => false,
      scrollIntoView: () => {},
    });
    Object.assign(URL, {
      createObjectURL: () => "blob:preview",
      revokeObjectURL: () => {},
    });
    vi.stubGlobal("IntersectionObserver", EverythingInView);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
    Reflect.deleteProperty(Element.prototype, "setPointerCapture");
    Reflect.deleteProperty(Element.prototype, "hasPointerCapture");
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    Reflect.deleteProperty(URL, "createObjectURL");
    Reflect.deleteProperty(URL, "revokeObjectURL");
  });
}

class EverythingInView {
  constructor(
    private readonly report: (
      entries: { target: Element; isIntersecting: boolean }[],
    ) => void,
  ) {}
  observe(target: Element): void {
    this.report([{ target, isIntersecting: true }]);
  }
  unobserve(): void {}
  disconnect(): void {}
}

/** A project file with this figure, none of its images missing. */
export function projectOf(
  state: FigureState,
  filePath = "/figs/a.mosaic",
): LoadedProject {
  return {
    ok: true,
    filePath,
    file: toMosaicFile({ state, canvas: CANVAS, appVersion: "0.0.0" }),
    images: state.pool.map(({ id, filePath, mime }) => ({
      imageId: id,
      filePath,
      mime,
    })),
    missing: [],
    folders: [],
  };
}

/** Waits until the app has done what the answers of its `api` set off. */
export const settled = (): Promise<void> =>
  act(() => new Promise<void>((done) => setTimeout(done, 5)));

/** What lies in each folder, in the tree's order. "sub/" is a folder. */
export type FakeFolders = Record<string, string[] | "unreadable">;

/**
 * Folders for the file tree: `{ "/pics": ["sub/", "a.png"], "/pics/sub": [] }`.
 * One that isn't there is missing. Give its `api` to `stubApi` or `openInApp`.
 */
export function fakeDisk(folders: FakeFolders) {
  let picked: string | null = null;
  const handlers = new Set<(folder: string) => void>();
  const disk = {
    /** Every folder that was read, in order. */
    listed: [] as string[],
    /** The set that is watched now. */
    watched: [] as string[],
    /** Chooses the folder with the left panel's "Open folder…". */
    async open(folder: string): Promise<void> {
      picked = folder;
      fireEvent.click(
        filePanel().getAllByRole("button", { name: "Open folder…" })[0]!,
      );
      await settled();
    },
    /** Changes what lies in a folder, and tells the app. */
    async change(folder: string, names: string[]): Promise<void> {
      folders[folder] = names;
      act(() => handlers.forEach((report) => report(folder)));
      await settled();
    },
    api: {
      pickFolder: () => Promise.resolve(picked),
      listFolder: (folder) => {
        disk.listed.push(folder);
        const names = folders[folder];
        if (names === undefined || names === "unreadable") {
          const reason = names === undefined ? "missing" : "unreadable";
          return Promise.resolve({ ok: false, reason });
        }
        const entries = names.map((name) => entryOf(folder, name));
        return Promise.resolve({ ok: true, entries });
      },
      watchFolders: (all) => {
        disk.watched = all;
      },
      onFolderChanged: (handler) => {
        handlers.add(handler);
        return () => handlers.delete(handler);
      },
    } satisfies Partial<MosaicApi>,
  };
  return disk;
}

function entryOf(folder: string, name: string): FolderEntry {
  const path = `${folder}/${name}`;
  if (name.endsWith("/")) {
    return { kind: "folder", name: name.slice(0, -1), path: path.slice(0, -1) };
  }
  const stamp = { bytes: 1, mtimeMs: 1 };
  return { kind: "image", name, path, mime: "image/png", stamp };
}

const panelElement = () =>
  screen.getByRole("complementary", { name: "Images" });

/** The left panel of the visible tab. */
export const filePanel = () => within(panelElement());

/** Each line of the file tree, as it reads: "sub", "a.png✓ 2". */
export const treeLines = (): (string | null)[] =>
  Array.from(
    panelElement().querySelectorAll(".file-tree li"),
    (line) => line.textContent,
  );

/** Each line of "Other images", as it reads: "a.png✓", or "a.png×". */
export const otherLines = (): (string | null)[] =>
  Array.from(
    filePanel()
      .queryByRole("region", { name: "Other images" })
      ?.querySelectorAll("li") ?? [],
    (line) => line.textContent,
  );

/** The row of a file in the left panel, which has its path as `data-file`. */
export const fileRow = (name: string): HTMLElement =>
  filePanel()
    .getAllByText(name)
    .map((text) => text.closest<HTMLElement>("[data-file]"))
    .find((row) => row !== null)!;

/**
 * Puts a `window.api` in place that can show images; `more` is what else the
 * test needs. Gives what chooses an item of the native menu, or a folder of
 * its Open Recent Folder, and waits until the app has done it. Needs
 * `stubBrowser`, which removes the api again.
 */
export function stubApi(
  more: Partial<MosaicApi>,
): (choice: MenuEvent | { recentFolder: string }) => Promise<void> {
  let sendMenuEvent: ((event: MenuEvent) => void) | undefined;
  let openRecentFolder: ((folder: string) => void) | undefined;
  const api: Partial<MosaicApi> = {
    ...fakeDisk({}).api,
    loadPreview: () =>
      Promise.resolve({
        ok: true,
        preview: { width: 1600, height: 1200, webp: new Uint8Array(1) },
      }),
    syncRecentFolders: (folders) =>
      Promise.resolve(folders.map((path) => ({ path, label: basename(path) }))),
    onOpenRecentFolder: (cb) => {
      openRecentFolder = cb;
      return () => {};
    },
    onMenuEvent: (cb) => {
      sendMenuEvent = cb;
      return () => {};
    },
    onAppEvent: () => () => {},
    onSelectTab: () => () => {},
    syncTabs: () => {},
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
    ...more,
  };
  vi.stubGlobal("api", api);
  return (choice) =>
    act(async () => {
      if (typeof choice === "string") sendMenuEvent?.(choice);
      else openRecentFolder?.(choice.recentFolder);
      await new Promise((done) => setTimeout(done, 5));
    });
}

/**
 * Renders the app and opens a project with this figure in it. The figure is
 * shown at its own size, 800 × 600 px, with its corner at (0, 0).
 */
export async function openInApp(
  state: FigureState,
  more: Partial<MosaicApi> = {},
): Promise<void> {
  const chooseInMenu = stubApi({
    loadProject: () => Promise.resolve(projectOf(state)),
    ...more,
  });
  render(<App />);
  await chooseInMenu("menu:open");
}
