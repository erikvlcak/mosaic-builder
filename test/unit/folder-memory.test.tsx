// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react";
import type { RecentFolder } from "../../src/preload/api";
import { App } from "../../src/renderer/App";
import { useFolderMemory } from "../../src/renderer/folders/useFolderMemory";
import { initialFigureState } from "../../src/renderer/model/figure-state";
import {
  fakeDisk,
  filePanel,
  projectOf,
  settled,
  stubApi,
  stubBrowser,
  treeLines,
} from "../helpers/app";
import { item, menu } from "../helpers/menus";

stubBrowser();

const arrow = () =>
  filePanel().getByRole<HTMLButtonElement>("button", {
    name: "Recent folders",
  });
/** The panel's list, without "Clear list". */
function recentLabels(): (string | null)[] {
  fireEvent.click(arrow());
  const items = screen.getAllByRole("menuitem").map((el) => el.textContent);
  fireEvent.keyDown(menu()!, { key: "Escape" });
  return items.slice(0, -1);
}

describe("recent folders (B7)", () => {
  it("open without a dialog from the panel and the File menu, and Clear list empties the list", async () => {
    const disk = fakeDisk({ "/pics": ["a.png"], "/scans": ["b.png"] });
    const syncRecentFolders = vi.fn((folders: string[]) =>
      Promise.resolve(folders.map((path) => ({ path, label: path.slice(1) }))),
    );
    const pickFolder = vi.fn(disk.api.pickFolder);
    const chooseInMenu = stubApi({
      ...disk.api,
      pickFolder,
      syncRecentFolders,
      loadProject: () => Promise.resolve(projectOf(initialFigureState())),
    });
    render(<App />);
    await settled();
    expect(arrow().disabled).toBe(true);
    await disk.open("/pics");
    await disk.open("/scans");

    // A project without folders takes the untouched tab.
    await chooseInMenu("menu:open");
    expect(treeLines()).toEqual([]);
    pickFolder.mockClear();
    expect(recentLabels()).toEqual(["scans", "pics"]);
    fireEvent.click(arrow());
    expect(item("pics").title).toBe("/pics");
    fireEvent.click(item("pics"));
    await settled();
    expect(menu()).toBeNull();
    expect(treeLines()).toEqual(["pics", "a.png"]);
    await chooseInMenu({ recentFolder: "/scans" });
    expect(treeLines()).toEqual(["pics", "a.png", "scans", "b.png"]);
    expect(pickFolder).not.toHaveBeenCalled();

    // Already in the tree, and still the newest now.
    await chooseInMenu({ recentFolder: "/pics" });
    expect(recentLabels()).toEqual(["pics", "scans"]);

    fireEvent.click(arrow());
    fireEvent.click(item("Clear list"));
    await settled();
    expect(arrow().disabled).toBe(true);
    // Main fills the File menu with these.
    expect(syncRecentFolders).toHaveBeenLastCalledWith([]);
    await disk.open("/pics");
    await chooseInMenu("menu:clear-recent-folders");
    expect(arrow().disabled).toBe(true);
  });

  it("are those the user opened, not those that came with a project", async () => {
    const disk = fakeDisk({ "/pics": [], "/found": [] });
    const folders = [{ path: "/gone", expanded: ["."] }];
    const pickFolder = vi.fn(disk.api.pickFolder);
    const chooseInMenu = stubApi({
      ...disk.api,
      pickFolder,
      loadProject: () =>
        Promise.resolve({ ...projectOf(initialFigureState()), folders }),
    });
    render(<App />);
    await chooseInMenu("menu:open");
    expect(arrow().disabled).toBe(true);

    pickFolder.mockResolvedValueOnce("/found");
    const note = filePanel().getByText("Folder not found");
    fireEvent.click(within(note).getByRole("button"));
    await settled();
    pickFolder.mockResolvedValueOnce("/pics");
    await chooseInMenu("menu:open-folder");
    expect(recentLabels()).toEqual(["pics", "found"]);
  });

  it("are the ten last opened, once each, also after a restart", () => {
    const sync = vi.fn<(folders: string[]) => Promise<RecentFolder[]>>(() =>
      Promise.resolve([]),
    );
    const api = { syncRecentFolders: sync };
    const first = renderHook(() => useFolderMemory(api));
    act(() => {
      for (let i = 1; i <= 11; i++) first.result.current.noteOpened(`/f${i}`);
      // The accent as a character of its own, then joined to its letter.
      first.result.current.noteOpened("/cafe\u0301");
      first.result.current.noteOpened("/f5");
      first.result.current.noteOpened("/caf\u00e9");
    });
    first.unmount();
    sync.mockClear();
    renderHook(() => useFolderMemory(api));
    expect(sync.mock.calls).toEqual([
      [
        [
          "/caf\u00e9",
          "/f5",
          "/f11",
          "/f10",
          "/f9",
          "/f8",
          "/f7",
          "/f6",
          "/f4",
          "/f3",
        ],
      ],
    ]);
  });

  it("leave out a folder while it is gone, and never show an older answer over a newer one", async () => {
    const answers: ((paths: string[]) => Promise<void>)[] = [];
    const api = {
      syncRecentFolders: () =>
        new Promise<RecentFolder[]>((resolve) => {
          answers.push((paths) => {
            resolve(paths.map((path) => ({ path, label: path })));
            return settled();
          });
        }),
    };
    const { result } = renderHook(() => useFolderMemory(api));
    const shown = () => result.current.recent.map((folder) => folder.path);
    act(() => result.current.noteOpened("/usb"));
    act(() => result.current.noteOpened("/pics"));
    await answers[2]!(["/pics", "/usb"]);
    await answers[1]!(["/usb"]);
    expect(shown()).toEqual(["/pics", "/usb"]);

    fireEvent.focus(window);
    await answers[3]!(["/pics"]);
    expect(shown()).toEqual(["/pics"]);
    fireEvent.focus(window);
    fireEvent.focus(window);
    await answers[5]!(["/pics", "/usb"]);
    await answers[4]!(["/pics"]);
    expect(shown()).toEqual(["/pics", "/usb"]);
    // An answer asks for nothing.
    expect(answers).toHaveLength(6);
  });
});

describe("what is stored", () => {
  it("starts empty when it is broken, and lasts until the app is closed when it can't be written", async () => {
    localStorage.setItem("mosaic-recent-folders", "[1");
    localStorage.setItem("mosaic-last-open-folders", '{"open":"/pics"}');
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    const disk = fakeDisk({ "/pics": ["a.png"] });
    stubApi(disk.api);
    render(<App />);
    await settled();
    expect(treeLines()).toEqual([]);
    expect(arrow().disabled).toBe(true);
    await disk.open("/pics");
    expect(recentLabels()).toEqual(["pics"]);
  });
});
