import {
  act,
  createEvent,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import type {
  FolderEntry,
  ImageHeader,
  MenuEvent,
  MosaicApi,
  OpenedImageDto,
  WorkingCopyResult,
} from "../../src/preload/api";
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
    version: "v1",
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
      missingFolders: (all) =>
        Promise.resolve(all.filter((folder) => folders[folder] === undefined)),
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

const settingsButton = () =>
  screen.getByRole("button", { name: "Figure settings" });

/** A section of Figure settings in the visible tab, opened where it isn't. */
export function settingsOf(section: string) {
  if (settingsButton().getAttribute("aria-pressed") !== "true") {
    fireEvent.click(settingsButton());
  }
  const panel = within(
    screen.getByRole("complementary", { name: "Figure settings" }),
  );
  const title = panel.getByRole("button", { name: section });
  if (title.getAttribute("aria-expanded") !== "true") fireEvent.click(title);
  return within(panel.getByRole("group", { name: section }));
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
 * A drag event as a browser sends it: jsdom has no DragEvent, and leaves out
 * the pointer's place. False when the app has prevented the default.
 */
export function sendDrag(
  type: "dragOver" | "dragLeave" | "drop",
  target: Element,
  [clientX, clientY]: readonly [number, number],
  dataTransfer: object,
): boolean {
  const event = createEvent[type](target);
  Object.defineProperties(event, {
    clientX: { value: clientX },
    clientY: { value: clientY },
    dataTransfer: { value: dataTransfer },
  });
  return fireEvent(target, event);
}

/**
 * Drops files from another app, as a browser does it: the app gets them only
 * with the drop, and no drop where it doesn't want one. Gives what the pointer
 * showed.
 */
export async function dropFiles(
  target: Element,
  paths: readonly string[],
  point: readonly [number, number] = [0, 0],
): Promise<string> {
  const data = {
    types: ["Files"],
    files: [] as File[],
    getData: () => "",
    dropEffect: "none",
  };
  if (sendDrag("dragOver", target, point, data)) data.dropEffect = "none";
  if (data.dropEffect !== "none") {
    data.files = paths.map((path) => new File([], path));
    if (sendDrag("drop", target, point, data)) {
      throw new Error("A browser would open the file.");
    }
    data.files = [];
  }
  await settled();
  return data.dropEffect;
}

/** By the name alone: `docx` is refused, and a folder has no dot. */
const readPaths: MosaicApi["readPaths"] = (paths) => {
  const isImage = (path: string) => /\.(png|jpe?g|tiff?)$/.test(path);
  const others = paths.filter((path) => basename(path).includes("."));
  return Promise.resolve({
    folders: paths.filter((path) => !others.includes(path)),
    files: others.filter(isImage).map(openedImage),
    refused: others
      .filter((path) => !isImage(path))
      .map((path) => `${basename(path)} is not a PNG, JPEG or TIFF image.`),
  });
};

/** `readPaths` that waits until the test answers it. */
export function slowReads() {
  const waiting: (() => void)[] = [];
  const slowly: MosaicApi["readPaths"] = (paths) =>
    new Promise((resolve) => {
      waiting.push(() => void readPaths(paths).then(resolve));
    });
  return {
    readPaths: slowly,
    /** Answers all that wait, in order. */
    answer: async (): Promise<void> => {
      waiting.splice(0).forEach((send) => send());
      await settled();
    },
  };
}

export const openedImage = (filePath: string): OpenedImageDto => ({
  filePath,
  mime: "image/png",
  width: 200,
  height: 100,
  bitDepth: 8,
  pages: 1,
  stamp: { bytes: 1, mtimeMs: 1 },
});

/** The picture of a file with this header. */
export const copyWith = (header: ImageHeader): WorkingCopyResult => ({
  ok: true,
  copy: { width: 20, height: 10, rgba: new Uint8Array(800), header },
});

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
    readPaths,
    pathOfFile: (file) => file.name,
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
    setTheme: () => {},
    loadWorkingCopy: (filePath) =>
      Promise.resolve(copyWith(openedImage(filePath))),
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
