// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react";
import type {
  FolderEntry,
  FolderListing,
  MosaicApi,
} from "../../src/preload/api";
import { App } from "../../src/renderer/App";
import { useDocumentFolders } from "../../src/renderer/hooks/useDocumentFolders";
import { NO_FOLDERS } from "../../src/renderer/model/folders";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import {
  fakeDisk,
  type FakeFolders,
  filePanel,
  fileRow,
  openInApp,
  projectOf,
  settled,
  openedImage,
  stubApi,
  stubBrowser,
  treeLines,
} from "../helpers/app";
import { image } from "../helpers/figures";

stubBrowser();

const noop = () => {};

const scrolledTo = vi.fn<(line: string | null) => void>();
beforeEach(() => {
  scrolledTo.mockReset();
  Element.prototype.scrollIntoView = function (this: Element) {
    // The strip shows the active tab the same way.
    if (!this.matches(".tab")) scrolledTo(this.textContent);
  };
});

/** Images in the first panels, each `[id, file]`. */
function figureOf(...files: [string, string][]): FigureState {
  const blank = initialFigureState();
  return {
    ...blank,
    pool: files.map(([id, filePath]) => ({ ...image(id), filePath })),
    panels: blank.panels.map((p, i) => {
      const imageId = files[i]?.[0];
      return imageId === undefined
        ? p
        : { ...p, imageId, transform: DEFAULT_TRANSFORM };
    }),
  };
}

const folderRow = (name: string) =>
  filePanel().getByRole("button", { name: new RegExp(`^${name}`) });
const isHighlighted = (row: HTMLElement) =>
  row.getAttribute("aria-current") === "true";

describe("opening folders", () => {
  it("shows what lies in the folder and adds nothing to the project (B1, B20)", async () => {
    const disk = fakeDisk({ "/pics": ["sub/", "img2.png", "img10.png"] });
    stubApi({
      ...disk.api,
      openImages: () =>
        Promise.resolve({
          canceled: false,
          files: [openedImage("/figs/img2.png")],
          refused: [],
        }),
    });
    render(<App />);
    expect(treeLines()).toEqual([]);

    await disk.open("/pics");
    expect(treeLines()).toEqual(["pics", "sub", "img2.png", "img10.png"]);
    // It shows only while the project has no image.
    const card = within(screen.getByTestId("getting-started"));
    expect(card.getByText("Open the folder with your images.")).toBeTruthy();
    expect(card.getByRole("button", { name: "Open folder…" })).toBeTruthy();

    fireEvent.click(screen.getByTestId("browse-zone-0-0"));
    await settled();
    expect(screen.queryByTestId("getting-started")).toBeNull();
  });

  it("opens the folder picked from the Get started card (B20)", async () => {
    stubApi({
      ...fakeDisk({ "/pics": ["a.png"] }).api,
      pickFolder: () => Promise.resolve("/pics"),
    });
    render(<App />);
    const card = within(screen.getByTestId("getting-started"));
    fireEvent.click(card.getByRole("button", { name: "Open folder…" }));
    await settled();
    expect(treeLines()).toEqual(["pics", "a.png"]);
  });

  it("leaves only the parent when a parent is opened (B6)", async () => {
    const disk = fakeDisk({ "/figs": ["may/"], "/figs/may": ["a.png"] });
    stubApi(disk.api);
    render(<App />);
    await disk.open("/figs/may");
    await disk.open("/figs");
    expect(treeLines()).toEqual(["figs", "may", "a.png"]);
  });

  it("shows a folder that lies in an open one where it is (B6)", async () => {
    const disk = fakeDisk({
      "/figs": ["may/"],
      "/figs/may": ["raw/"],
      "/figs/may/raw": ["a.png"],
    });
    /** The tree at the moment it scrolled. */
    const trees: (string | null)[][] = [];
    scrolledTo.mockImplementation(() => trees.push(treeLines()));
    stubApi(disk.api);
    render(<App />);
    await disk.open("/figs");
    expect(isHighlighted(folderRow("figs"))).toBe(true);

    await disk.open("/figs/may/raw");
    expect(treeLines()).toEqual(["figs", "may", "raw", "a.png"]);
    expect(isHighlighted(folderRow("raw"))).toBe(true);
    expect(isHighlighted(folderRow("figs"))).toBe(false);
    expect(scrolledTo.mock.calls).toEqual([["figs"], ["raw"]]);
    expect(trees).toEqual([["figs", "may"], treeLines()]);
    await disk.change("/figs", ["may/", "b.png"]);
    expect(scrolledTo).toHaveBeenCalledTimes(2);

    // The same folder once more, then the next press in the tree.
    await disk.open("/figs/may/raw");
    expect(scrolledTo).toHaveBeenCalledTimes(3);
    fireEvent.pointerDown(fileRow("a.png"));
    expect(isHighlighted(folderRow("raw"))).toBe(false);
  });

  it("lists a hidden folder of an open one by itself, whichever comes first", async () => {
    const disk = fakeDisk({ "/data": ["a.png"], "/data/.raw": ["b.png"] });
    stubApi(disk.api);
    render(<App />);
    await disk.open("/data");
    await disk.open("/data/.raw");
    expect(treeLines()).toEqual(["data", "a.png", ".raw", "b.png"]);
    expect(isHighlighted(folderRow(".raw"))).toBe(true);

    cleanup();
    localStorage.clear();
    render(<App />);
    await disk.open("/data/.raw");
    await disk.open("/data");
    expect(treeLines()).toEqual([".raw", "b.png", "data", "a.png"]);
  });

  it("offers to find a folder that is gone, and puts it in the same place (B9)", async () => {
    const disk = fakeDisk({
      "/pics": [],
      "/locked": "unreadable",
      "/new/moved": ["a.png"],
    });
    const pickFolder = vi.fn<MosaicApi["pickFolder"]>(disk.api.pickFolder);
    stubApi({ ...disk.api, pickFolder });
    render(<App />);
    await disk.open("/old/gone");
    await disk.open("/pics");
    await disk.open("/locked");
    expect(treeLines()).toEqual([
      "gone",
      "Folder not foundOpen folder…",
      "pics",
      "No images here",
      "locked",
      "This folder can't be read",
    ]);

    pickFolder.mockResolvedValueOnce("/new/moved");
    const note = filePanel().getByText("Folder not found");
    fireEvent.click(within(note).getByRole("button"));
    await settled();
    expect(treeLines().slice(0, 3)).toEqual(["moved", "a.png", "pics"]);
  });

  it("says why the folder window didn't open", async () => {
    stubApi({
      ...fakeDisk({}).api,
      pickFolder: () => Promise.reject(new Error("no window")),
    });
    render(<App />);
    fireEvent.click(filePanel().getByRole("button", { name: "Open folder…" }));
    await settled();
    expect(screen.getByText("no window")).toBeTruthy();
  });
});

describe("keeping up with the disk (B4)", () => {
  it("reads a folder again when it changes, on expanding it and on the return to the app", async () => {
    const disk = fakeDisk({
      "/pics": ["sub/", "a.png"],
      "/pics/sub": ["b.png"],
    });
    stubApi(disk.api);
    render(<App />);
    await disk.open("/pics");
    expect(disk.listed.splice(0)).toEqual(["/pics"]);
    fireEvent.click(folderRow("sub"));
    await settled();
    expect(disk.listed.splice(0)).toEqual(["/pics/sub"]);
    expect(disk.watched).toEqual(["/pics", "/pics/sub"]);

    await disk.change("/pics", ["sub/", "a.png", "c.png"]);
    expect(disk.listed.splice(0)).toEqual(["/pics"]);
    expect(treeLines()).toEqual(["pics", "sub", "b.png", "a.png", "c.png"]);

    fireEvent.focus(window);
    await settled();
    expect(disk.listed.splice(0)).toEqual(["/pics", "/pics/sub"]);

    // What is below a collapsed folder is off the screen too.
    fireEvent.click(folderRow("pics"));
    expect(disk.watched).toEqual([]);
    fireEvent.click(folderRow("pics"));
    await settled();
    expect(new Set(disk.listed)).toEqual(new Set(["/pics", "/pics/sub"]));
  });

  it("follows a collapsed folder that goes away and comes back (D7)", async () => {
    const folders: FakeFolders = { "/pics": ["a.png"] };
    const disk = fakeDisk(folders);
    stubApi(disk.api);
    render(<App />);
    await disk.open("/pics");
    fireEvent.click(folderRow("pics"));
    await settled();
    disk.listed.length = 0;

    delete folders["/pics"];
    fireEvent.focus(window);
    await settled();
    expect(treeLines()).toEqual(["pics", "Folder not foundOpen folder…"]);
    folders["/pics"] = ["a.png"];
    fireEvent.focus(window);
    await settled();
    expect(treeLines()).toEqual(["pics"]);
    expect(disk.listed).toEqual([]);
  });

  it("reads the subfolders again of a folder that comes back", async () => {
    const folders: FakeFolders = {
      "/run": ["sub/", "e1.png"],
      "/run/sub": ["s1.png"],
    };
    const disk = fakeDisk(folders);
    const watchFolders = vi.fn(disk.api.watchFolders);
    stubApi({ ...disk.api, watchFolders });
    render(<App />);
    await disk.open("/run");
    fireEvent.click(folderRow("sub"));
    await settled();
    const tree = treeLines();
    expect(tree).toEqual(["run", "sub", "s1.png", "e1.png"]);

    delete folders["/run"];
    delete folders["/run/sub"];
    fireEvent.focus(window);
    await settled();
    expect(treeLines()).toEqual(["run", "Folder not foundOpen folder…"]);

    folders["/run/sub"] = ["s1.png"];
    watchFolders.mockClear();
    // The watcher of the folder inside went with it, so only this one tells.
    await disk.change("/run", ["sub/", "e1.png"]);
    expect(treeLines()).toEqual(tree);
    expect(watchFolders).toHaveBeenCalledWith(["/run", "/run/sub"]);
  });

  it("never puts an older check for a collapsed folder over its listing", async () => {
    const disk = fakeDisk({ "/pics": ["a.png"] });
    const answers: ((missing: string[]) => void)[] = [];
    stubApi({
      ...disk.api,
      missingFolders: () => new Promise((resolve) => answers.push(resolve)),
    });
    render(<App />);
    await disk.open("/pics");
    const toggle = async () => {
      fireEvent.click(folderRow("pics"));
      await settled();
    };
    await toggle();
    fireEvent.focus(window);
    expect(answers).toHaveLength(2);
    await toggle();
    answers[0]!(["/pics"]);
    await settled();
    expect(treeLines()).toEqual(["pics", "a.png"]);

    await toggle();
    answers[1]!(["/pics"]);
    await settled();
    expect(treeLines()).toEqual(["pics"]);
    answers[2]!(["/pics"]);
    await settled();
    expect(treeLines()).toEqual(["pics", "Folder not foundOpen folder…"]);
  });

  it("checks for missing folders in the active tab only, and not over a read on its way", async () => {
    const answers: ((missing: string[]) => void)[] = [];
    const api = {
      ...fakeDisk({}).api,
      listFolder: () => new Promise<FolderListing>(noop),
      missingFolders: () =>
        new Promise<string[]>((resolve) => answers.push(resolve)),
    };
    const initial = { open: ["/pics"], expanded: [] };
    const { result, rerender } = renderHook(
      ({ isActive }) =>
        useDocumentFolders({
          api,
          initial,
          isActive,
          pushToast: noop,
          onOpened: noop,
          onOpenChange: noop,
        }),
      { initialProps: { isActive: false } },
    );
    fireEvent.focus(window);
    expect(answers).toHaveLength(0);
    rerender({ isActive: true });
    expect(answers).toHaveLength(1);

    act(() => result.current.toggle("/pics"));
    answers[0]!(["/pics"]);
    await settled();
    expect(result.current.rows.map((row) => row.kind)).toEqual(["folder"]);
  });

  it("draws nothing again when a check finds nothing new", async () => {
    const folders: FakeFolders = { "/pics": [] };
    const { api } = fakeDisk(folders);
    const missingFolders = vi.fn(api.missingFolders);
    const { result } = renderHook(() =>
      useDocumentFolders({
        api: { ...api, missingFolders },
        initial: { open: ["/pics", "/gone"], expanded: [] },
        isActive: true,
        pushToast: noop,
        onOpened: noop,
        onOpenChange: noop,
      }),
    );
    await settled();
    expect(result.current.rows.map((row) => row.kind)).toEqual([
      "folder",
      "folder",
      "note",
    ]);
    const before = result.current;
    fireEvent.focus(window);
    await settled();
    expect(missingFolders.mock.lastCall).toEqual([["/pics", "/gone"]]);
    expect(result.current).toBe(before);

    delete folders["/pics"];
    fireEvent.focus(window);
    act(() => result.current.close("/pics"));
    await settled();
    expect(result.current.rows).toHaveLength(2);
    act(() => result.current.open("/pics"));
    expect(result.current.rows).toHaveLength(3);
    await settled();
  });

  it("does nothing in a background tab, and catches up when it is shown again (B-keep7)", async () => {
    const disk = fakeDisk({ "/pics": ["a.png"] });
    const chooseInMenu = stubApi({
      ...disk.api,
      loadProject: () => Promise.resolve(projectOf(initialFigureState())),
    });
    render(<App />);
    await disk.open("/pics");
    fireEvent.click(screen.getByTestId("new-project"));
    // A project without folders, in the new tab.
    await chooseInMenu("menu:open");
    disk.listed.length = 0;
    expect(disk.watched).toEqual([]);
    fireEvent.focus(window);
    await disk.change("/pics", ["a.png", "b.png"]);
    expect(disk.listed).toEqual([]);

    fireEvent.click(screen.getAllByRole("tab")[0]!);
    await settled();
    expect(disk.watched).toEqual(["/pics"]);
    expect(treeLines()).toEqual(["pics", "a.png", "b.png"]);
  });

  it("never puts an older answer over a newer one, nor one into a closed folder", async () => {
    const answers: ((names: string[]) => Promise<void>)[] = [];
    const api = {
      ...fakeDisk({}).api,
      listFolder: () =>
        new Promise<FolderListing>((resolve) => {
          answers.push((names) => {
            const entries = names.map((name) => ({
              kind: "folder" as const,
              name,
              path: `/pics/${name}`,
            }));
            resolve({ ok: true, entries });
            return settled();
          });
        }),
    };
    const pushToast = vi.fn();
    const { result } = renderHook(() =>
      useDocumentFolders({
        api,
        initial: NO_FOLDERS,
        isActive: true,
        pushToast,
        onOpened: () => {},
        onOpenChange: () => {},
      }),
    );
    const names = () =>
      result.current.rows.map((row) => row.kind === "folder" && row.name);
    act(() => result.current.open("/pics"));
    fireEvent.focus(window);
    await answers[1]!(["new"]);
    expect(names()).toEqual(["pics", "new"]);
    await answers[0]!(["old"]);
    expect(names()).toEqual(["pics", "new"]);

    // The same once more: nothing has to be drawn again.
    const before = result.current;
    fireEvent.focus(window);
    await answers[2]!(["new"]);
    expect(result.current).toBe(before);

    fireEvent.focus(window);
    act(() => result.current.close("/pics"));
    await answers[3]!(["late"]);
    act(() => result.current.open("/pics"));
    expect(names()).toEqual(["pics"]);
  });

  it("keeps the rows of the files that didn't change when another one does", async () => {
    let bytes = 1;
    let report: (folder: string) => void = noop;
    const file = (name: string, size: number): FolderEntry => ({
      kind: "image",
      name,
      path: `/pics/${name}`,
      mime: "image/png",
      stamp: { bytes: size, mtimeMs: 1 },
    });
    const { result } = renderHook(() =>
      useDocumentFolders({
        api: {
          ...fakeDisk({}).api,
          listFolder: () =>
            Promise.resolve({
              ok: true,
              entries: [file("a.png", bytes), file("b.png", 1)],
            }),
          onFolderChanged: (handler) => {
            report = handler;
            return noop;
          },
        },
        initial: { open: ["/pics"], expanded: ["/pics"] },
        isActive: true,
        pushToast: noop,
        onOpened: noop,
        onOpenChange: noop,
      }),
    );
    await settled();
    const stamps = () =>
      result.current.rows.flatMap((row) =>
        row.kind === "file" ? [row.stamp] : [],
      );
    const [, before] = stamps();
    bytes = 2;
    report("/pics");
    await settled();
    expect(stamps()[0]).toEqual({ bytes: 2, mtimeMs: 1 });
    expect(stamps()[1]).toBe(before);
  });

  it("tells a folder opened after a loaded project from those shown before", () => {
    const { result } = renderHook(() =>
      useDocumentFolders({
        api: fakeDisk({}).api,
        initial: NO_FOLDERS,
        isActive: false,
        pushToast: vi.fn(),
        onOpened: () => {},
        onOpenChange: () => {},
      }),
    );
    act(() => result.current.open("/pics"));
    const before = result.current.shown;
    act(() => result.current.replaceAll(NO_FOLDERS));
    expect(result.current.shown).toBeNull();
    act(() => result.current.open("/pics"));
    expect(result.current.shown).toEqual({ path: "/pics" });
    expect(result.current.shown).not.toBe(before);
  });
});

describe("the rows", () => {
  it("counts the panels that show a file, and the used files of a collapsed folder (B11)", async () => {
    const disk = fakeDisk({
      "/pics": ["sub/", "a.png", "b.png", "c.png"],
      "/pics/sub": ["d.png"],
    });
    const state = figureOf(
      ["1", "/pics/a.png"],
      ["2", "/pics/a.png"],
      ["3", "/pics/b.png"],
      ["4", "/pics/sub/d.png"],
    );
    await openInApp(state, disk.api);
    await disk.open("/pics");
    expect(treeLines()).toEqual([
      "pics",
      "sub✓ 1",
      "a.png✓ 2",
      "b.png✓",
      "c.png",
    ]);
    fireEvent.click(folderRow("sub"));
    await settled();
    expect(treeLines().slice(1, 3)).toEqual(["sub", "d.png✓"]);
    fireEvent.click(folderRow("pics"));
    // Three files, although four panels show them.
    expect(treeLines()).toEqual(["pics✓ 3"]);
  });

  it("takes a file out of the project with its last panel (B12)", async () => {
    const disk = fakeDisk({ "/pics": ["a.png"] });
    await openInApp(figureOf(["1", "/pics/a.png"]), disk.api);
    await disk.open("/pics");
    fireEvent.click(screen.getByTestId("panel-0-0"));
    fireEvent.keyDown(window, { key: "Delete" });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(treeLines()).toEqual(["pics", "a.png"]);
    // It shows only while the project has no image.
    expect(screen.getByTestId("getting-started")).toBeTruthy();
  });

  it("highlights the selected panel's file, and neither expands nor scrolls (B18)", async () => {
    const disk = fakeDisk({
      "/pics": ["sub/", "a.png"],
      "/pics/sub": ["d.png"],
    });
    const state = figureOf(["1", "/pics/a.png"], ["2", "/pics/sub/d.png"]);
    await openInApp(state, disk.api);
    await disk.open("/pics");
    scrolledTo.mockReset();

    fireEvent.click(screen.getByTestId("panel-0-0"));
    expect(isHighlighted(fileRow("a.png"))).toBe(true);
    fireEvent.click(screen.getByTestId("panel-0-1"));
    expect(isHighlighted(fileRow("a.png"))).toBe(false);
    expect(treeLines()).toEqual(["pics", "sub✓ 1", "a.png✓"]);
    expect(scrolledTo).not.toHaveBeenCalled();
  });

  it("greys out a file without a preview, and lets no row drag its picture (B3)", async () => {
    const disk = fakeDisk({ "/pics": ["a.png", "float.png"] });
    stubApi({
      ...disk.api,
      loadPreview: (path) =>
        Promise.resolve(
          path === "/pics/float.png"
            ? { ok: false, reason: "unreadable", message: "no" }
            : {
                ok: true,
                preview: { width: 9, height: 9, webp: new Uint8Array(1) },
              },
        ),
    });
    render(<App />);
    await disk.open("/pics");
    const isGray = (name: string) =>
      fileRow(name).getAttribute("aria-disabled") === "true";
    expect(isGray("float.png")).toBe(true);
    expect(fileRow("float.png").draggable).toBe(false);
    expect(isGray("a.png")).toBe(false);
    expect(fileRow("a.png").querySelector("img")!.draggable).toBe(false);
  });

  it("a file that can be read again is no longer grey when the user returns (D7)", async () => {
    const loadPreview = vi
      .fn<MosaicApi["loadPreview"]>()
      .mockResolvedValueOnce({ ok: false, reason: "unreadable", message: "no" })
      .mockResolvedValue({
        ok: true,
        preview: { width: 9, height: 9, webp: new Uint8Array(1) },
      });
    const disk = fakeDisk({ "/pics": ["a.png"] });
    stubApi({ ...disk.api, loadPreview });
    render(<App />);
    await disk.open("/pics");
    const isGray = () => fileRow("a.png").getAttribute("aria-disabled");
    expect(isGray()).toBe("true");
    fireEvent.focus(window);
    await settled();
    expect(isGray()).not.toBe("true");
  });

  it("asks for the previews in view only, and keeps them when they scroll away", async () => {
    let report: (entries: object[]) => void = () => {};
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: typeof report) {
          report = callback;
        }
        observe(): void {}
        unobserve(): void {}
      },
    );
    const disk = fakeDisk({ "/pics": ["a.png", "b.png"] });
    const asked = vi.fn();
    stubApi({
      ...disk.api,
      loadPreview: (path) => {
        asked(path);
        return Promise.resolve({
          ok: true,
          preview: { width: 9, height: 9, webp: new Uint8Array(1) },
        });
      },
    });
    render(<App />);
    await disk.open("/pics");
    expect(asked).not.toHaveBeenCalled();

    async function scroll(isIntersecting: boolean): Promise<void> {
      const target = fileRow("b.png");
      act(() => report([{ target, isIntersecting }]));
      await settled();
    }
    await scroll(true);
    expect(asked.mock.calls).toEqual([["/pics/b.png"]]);
    await scroll(false);
    expect(fileRow("b.png").querySelector("img")).toBeTruthy();
  });
});
