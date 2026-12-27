// @vitest-environment jsdom
import { StrictMode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import type {
  MosaicApi,
  SaveProjectInput,
  SaveProjectResult,
} from "../../src/preload/api";
import { App } from "../../src/renderer/App";
import { initialFigureState } from "../../src/renderer/model/figure-state";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import type { MosaicFolder } from "../../src/renderer/model/schema";
import {
  fakeDisk,
  filePanel,
  projectOf,
  settled,
  stubApi,
  stubBrowser,
  treeLines,
} from "../helpers/app";
import { image } from "../helpers/figures";

stubBrowser();

const saveProject = vi.fn<MosaicApi["saveProject"]>();
const loadProject = vi.fn<MosaicApi["loadProject"]>();
beforeEach(() => {
  saveProject
    .mockReset()
    .mockResolvedValue({ ok: true, filePath: "/a", version: "v1" });
  loadProject.mockReset();
});

const DISK = {
  "/figs": ["may/"],
  "/figs/may": ["raw/", "a.png"],
  "/figs/may/raw": ["r.png"],
  "/pics": ["b.png"],
};

function start() {
  const disk = fakeDisk({ ...DISK });
  const pickFolder = vi.fn(disk.api.pickFolder);
  const chooseInMenu = stubApi({
    ...disk.api,
    pickFolder,
    saveProject,
    loadProject,
  });
  render(<App />, { wrapper: StrictMode });
  return { disk, pickFolder, chooseInMenu };
}

/** The next Open gives a project with these folders and unplaced images. */
function nextProject(
  folders: MosaicFolder[],
  pool: ImagePoolItem[] = [],
  filePath?: string,
): void {
  const project = projectOf({ ...initialFigureState(), pool }, filePath);
  loadProject.mockResolvedValueOnce({ ...project, folders });
}

const activeTab = () => screen.getByRole("tab", { selected: true });
const isUnsaved = () =>
  within(activeTab()).queryByLabelText("Unsaved changes") !== null;
async function press(folder: string): Promise<void> {
  fireEvent.click(filePanel().getByRole("button", { name: folder }));
  await settled();
}
const lastSaved = (): SaveProjectInput["file"] =>
  saveProject.mock.lastCall![0].file;

describe("a new project (B8)", () => {
  it("has the folders of the tab the user was in, and from then on its own", async () => {
    const { disk } = start();
    await disk.open("/figs/may");
    await press("raw");
    fireEvent.click(screen.getByTestId("new-project"));
    await settled();
    const tree = ["may", "raw", "r.png", "a.png"];
    expect(treeLines()).toEqual(tree);

    await disk.open("/figs");
    await press("figs");
    expect(treeLines()).toEqual(["figs"]);
    fireEvent.click(screen.getAllByRole("tab")[0]!);
    expect(treeLines()).toEqual(tree);

    // The user was in this tab last.
    cleanup();
    start();
    await settled();
    expect(treeLines()).toEqual(tree);
  });

  it("has the folders last open when the tab has none, and after a restart", async () => {
    const { disk, chooseInMenu } = start();
    await disk.open("/figs/may");
    nextProject([]);
    await chooseInMenu("menu:open");
    expect(treeLines()).toEqual([]);
    fireEvent.click(screen.getByTestId("new-project"));
    await settled();
    expect(treeLines()).toEqual(["may", "raw", "a.png"]);

    cleanup();
    start();
    await settled();
    expect(treeLines()).toEqual(["may", "raw", "a.png"]);
  });
});

describe("a saved project", () => {
  it("opens again with the same folders open and expanded (B9)", async () => {
    const { disk, chooseInMenu } = start();
    await disk.open("/figs/may");
    await disk.open("/pics");
    await press("raw");
    await press("pics");
    const tree = ["may", "raw", "r.png", "a.png", "pics"];
    expect(treeLines()).toEqual(tree);
    await chooseInMenu("menu:save");
    const { folders } = lastSaved() as { folders: MosaicFolder[] };
    await chooseInMenu("menu:close-tab");
    await press("may");
    expect(treeLines()).toEqual(["may", "pics"]);

    nextProject(folders);
    await chooseInMenu("menu:open");
    expect(treeLines()).toEqual(tree);
    expect(isUnsaved()).toBe(false);
  });

  it("opens in an untouched tab, with its folders in place of the copied ones (B-keep8)", async () => {
    const { disk, chooseInMenu } = start();
    await disk.open("/figs/may");
    nextProject([{ path: "/pics", expanded: ["."] }]);
    await chooseInMenu("menu:open");
    expect(screen.getAllByRole("tab")).toHaveLength(1);
    expect(treeLines()).toEqual(["pics", "b.png"]);
    expect(isUnsaved()).toBe(false);
  });

  it("says that a folder is gone that was saved collapsed (D12)", async () => {
    const { disk, chooseInMenu } = start();
    nextProject([
      { path: "/gone", expanded: [] },
      { path: "/pics", expanded: [] },
    ]);
    await chooseInMenu("menu:open");
    expect(treeLines()).toEqual([
      "gone",
      "Folder not foundOpen folder…",
      "pics",
    ]);
    expect(disk.listed).toEqual([]);
    expect(isUnsaved()).toBe(false);
  });

  it("is not unsaved when an open folder takes an unplaced image out of it", async () => {
    const { chooseInMenu } = start();
    const unplaced = [{ ...image("b"), filePath: "/pics/b.png" }];
    // Into the untouched tab, then into one of its own.
    for (const tabs of [1, 2]) {
      const folders = [{ path: "/pics", expanded: ["."] }];
      nextProject(folders, unplaced, `/${tabs}.mosaic`);
      await chooseInMenu("menu:open");
      expect(screen.getAllByRole("tab")).toHaveLength(tabs);
      // It shows only while the project has no image.
      expect(screen.getAllByTestId("getting-started")).toHaveLength(tabs);
      expect(isUnsaved()).toBe(false);
    }
  });

  it("is unsaved while other folders are open than in its file; a new one never is (B10)", async () => {
    const { disk, pickFolder, chooseInMenu } = start();
    await disk.open("/pics");
    await press("pics");
    expect(isUnsaved()).toBe(false);

    nextProject([{ path: "/old/caf\u00e9", expanded: [] }]);
    await chooseInMenu("menu:open");
    await press("caf\u00e9");
    expect(isUnsaved()).toBe(false);

    /** Finds the folder that is missing, somewhere that is missing too. */
    async function replaceBy(folder: string): Promise<void> {
      pickFolder.mockResolvedValueOnce(folder);
      const note = filePanel().getByText("Folder not found");
      fireEvent.click(within(note).getByRole("button"));
      await settled();
    }
    await replaceBy("/new");
    expect(isUnsaved()).toBe(true);
    // The saved one again, with the accent as a character of its own.
    await replaceBy("/old/cafe\u0301");
    expect(isUnsaved()).toBe(false);

    await disk.open("/pics");
    expect(isUnsaved()).toBe(true);
    await chooseInMenu("menu:undo");
    expect(treeLines()).toContain("pics");
    expect(isUnsaved()).toBe(true);
  });

  it("has the folders of the moment it was saved, not those opened during the write", async () => {
    let finish: (result: SaveProjectResult) => void = () => {};
    saveProject.mockReturnValue(new Promise((done) => (finish = done)));
    const { disk, chooseInMenu } = start();
    await disk.open("/pics");
    await chooseInMenu("menu:save");
    await disk.open("/figs/may");
    await act(async () => {
      finish({ ok: true, filePath: "/a.mosaic", version: "v1" });
      await settled();
    });
    expect(lastSaved()).toMatchObject({ folders: [{ path: "/pics" }] });
    expect(isUnsaved()).toBe(true);
    await chooseInMenu("menu:save");
    expect(isUnsaved()).toBe(false);
  });
});
