// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { MosaicApi } from "../../src/preload/api";
import { App } from "../../src/renderer/App";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import {
  fakeDisk,
  filePanel,
  fileRow,
  openedImage,
  openInApp,
  otherLines,
  projectOf,
  settled,
  stubApi,
  stubBrowser,
  treeLines,
} from "../helpers/app";
import { image, label } from "../helpers/figures";
import { isGray, item, menu } from "../helpers/menus";

// Read once on import: only a Mac has a Finder.
vi.hoisted(() =>
  Object.defineProperty(navigator, "userAgent", { value: "Macintosh" }),
);

stubBrowser();

const scrolledTo = vi.fn<(el: Element) => void>();
const showInFolder = vi.fn<MosaicApi["showInFolder"]>();
beforeEach(() => {
  scrolledTo.mockReset();
  showInFolder.mockReset().mockResolvedValue(null);
  Element.prototype.scrollIntoView = function (this: Element) {
    // The strip shows the active tab the same way.
    if (!this.matches(".tab")) scrolledTo(this);
  };
});

/** Two rows and columns, with the images of these paths in the panels. */
function figureOf(inPanels: (string | null)[], waiting: string[] = []) {
  const blank = initialFigureState();
  const from = (id: string, filePath: string) => ({
    ...image(id),
    filename: filePath.split("/").at(-1)!,
    filePath,
  });
  const placed = inPanels.flatMap((path, i) =>
    path === null ? [] : [from(`p${i}`, path)],
  );
  const state: FigureState = {
    ...blank,
    pool: [...placed, ...waiting.map((path, i) => from(`w${i}`, path))],
    panels: blank.panels.map((p, i) =>
      (inPanels[i] ?? null) === null
        ? p
        : { ...p, imageId: `p${i}`, transform: DEFAULT_TRANSFORM },
    ),
  };
  return state;
}

/** Opens the figure with the folder `/pics` in the tree. */
async function start(figure: FigureState, more: Partial<MosaicApi> = {}) {
  const disk = fakeDisk({
    "/pics": ["sub/", "a.png", "b.png", "c.png"],
    "/pics/sub": [],
  });
  await openInApp(figure, {
    ...disk.api,
    readPaths: (paths) =>
      Promise.resolve({
        folders: [],
        files: paths.map(openedImage),
        refused: [],
      }),
    showInFolder,
    ...more,
  });
  await disk.open("/pics");
  scrolledTo.mockReset();
  return disk;
}

const folderRow = (name: string) =>
  filePanel().getByRole("button", { name: new RegExp(`^${name}`) });
const items = () =>
  screen
    .getAllByRole("menuitem")
    .map((el) => (isGray(el) ? `(${el.textContent})` : el.textContent));
/** False when the page has taken the event for itself. */
const rightClick = (el: Element) =>
  fireEvent.contextMenu(el, { button: 2, clientX: 30, clientY: 40 });
async function choose(el: Element, name: string): Promise<void> {
  rightClick(el);
  fireEvent.click(item(name));
  await settled();
}
const selectedPanels = () =>
  Array.from(
    document.querySelectorAll<HTMLElement>("[data-mode]"),
    (el) => el.dataset.testid,
  );
const isSelected = (name: string) =>
  fileRow(name).getAttribute("aria-pressed") === "true";
async function undo(): Promise<void> {
  fireEvent.click(screen.getByTestId("undo-btn"));
  await settled();
}

describe("the menus of the left panel (B17)", () => {
  it("offer what makes sense for a file, an other image and a folder", async () => {
    await start(figureOf(["/pics/a.png", "/old/in.png"], ["/old/out.png"]));
    const place = "Place in first empty panel";
    const unused = ["(Show in figure)", "(Remove from figure)"];
    const used = ["Show in figure", "Remove from figure"];
    rightClick(fileRow("a.png"));
    expect(items()).toEqual([place, ...used, "Show in Finder"]);
    rightClick(fileRow("b.png"));
    expect(items()).toEqual([place, ...unused, "Show in Finder"]);
    rightClick(fileRow("in.png"));
    const other = ["Show in Finder", "Remove from project"];
    expect(items()).toEqual([place, ...used, ...other]);
    rightClick(fileRow("out.png"));
    expect(items()).toEqual([place, ...unused, ...other]);
    rightClick(folderRow("pics"));
    expect(items()).toEqual(["Show in Finder", "Close folder"]);
    rightClick(folderRow("sub"));
    expect(items()).toEqual(["Show in Finder"]);
  });

  it("place the file, or every selected one when it is one of them", async () => {
    await start(figureOf(["/pics/c.png"]));
    fireEvent.click(fileRow("a.png"));
    fireEvent.click(fileRow("b.png"), { metaKey: true });
    rightClick(fileRow("c.png"));
    expect(["a.png", "b.png", "c.png"].map(isSelected)).toEqual([
      false,
      false,
      true,
    ]);
    fireEvent.keyDown(menu()!, { key: "Escape" });

    fireEvent.click(fileRow("a.png"));
    fireEvent.click(fileRow("b.png"), { metaKey: true });
    await choose(fileRow("b.png"), "Place 2 files in empty panels");
    expect(treeLines()).toEqual(["pics", "sub", "a.png✓", "b.png✓", "c.png✓"]);
    await choose(fileRow("a.png"), "Place in first empty panel");
    rightClick(fileRow("a.png"));
    expect(items()[0]).toBe("(Place in first empty panel)");
  });

  it("can't place a file that can't be read, but take it off its panels", async () => {
    await start(figureOf(["/pics/a.png"]), {
      loadPreview: () =>
        Promise.resolve({ ok: false, reason: "unreadable", message: "no" }),
    });
    rightClick(fileRow("a.png"));
    expect(items()).toEqual([
      "(Place in first empty panel)",
      "Show in figure",
      "Remove from figure",
      "Show in Finder",
    ]);
  });

  it("show the image in one of its panels, then in the next, alone and scrolled to", async () => {
    const figure = figureOf([
      null,
      "/pics/a.png",
      "/pics/b.png",
      "/pics/a.png",
    ]);
    await start({ ...figure, annotations: [label("t", 600, 100)] });
    fireEvent.pointerDown(screen.getByTestId("anno-hit-t"));
    fireEvent.pointerUp(screen.getByTestId("anno-hit-t"));
    for (const at of ["0-1", "1-1", "0-1"]) {
      await choose(fileRow("a.png"), "Show in figure");
      expect(selectedPanels()).toEqual([`panel-${at}`]);
      expect(scrolledTo.mock.lastCall).toEqual([
        screen.getByTestId(`panel-${at}`),
      ]);
    }
    expect(screen.queryByTestId("anno-selection-chrome-t")).toBeNull();

    fireEvent.doubleClick(screen.getByTestId("panel-1-0"));
    expect(screen.queryByTestId("frame-chrome")).not.toBeNull();
    await choose(fileRow("b.png"), "Show in figure");
    expect(screen.queryByTestId("frame-chrome")).toBeNull();
    expect(selectedPanels()).toEqual(["panel-1-0"]);
  });

  it("show the image in this tab, not in another one with the same panels", async () => {
    const figure = figureOf(["/old/x.png"]);
    const chooseInMenu = stubApi({
      loadProject: vi
        .fn<MosaicApi["loadProject"]>()
        .mockResolvedValueOnce(projectOf(figure, "/figs/a.mosaic"))
        .mockResolvedValueOnce(projectOf(figure, "/figs/b.mosaic")),
    });
    render(<App />);
    await chooseInMenu("menu:open");
    await chooseInMenu("menu:open");
    await choose(fileRow("x.png"), "Show in figure");
    const [hidden, visible] = screen.getAllByTestId("panel-0-0");
    expect(hidden!.closest("[style*='display: none']")).not.toBeNull();
    expect(scrolledTo.mock.calls).toEqual([[visible]]);
  });

  it("remove from the figure on every panel, in one undo step (B12)", async () => {
    const saveProject = vi.fn<MosaicApi["saveProject"]>(() =>
      Promise.resolve({ ok: false, reason: "canceled" }),
    );
    const old = "/old/x.png";
    const figure = figureOf(["/pics/a.png", old, "/pics/a.png", old]);
    await start(figure, { saveProject });
    await choose(fileRow("a.png"), "Remove from figure");
    expect(treeLines()).toEqual(["pics", "sub", "a.png", "b.png", "c.png"]);
    await choose(fileRow("x.png"), "Remove from figure");
    expect(otherLines()).toEqual(["x.png×"]);
    fireEvent.click(screen.getByTestId("save-project"));
    await settled();
    const { pool } = saveProject.mock.lastCall![0].file.state;
    expect(pool.map((i) => i.filePath)).toEqual([old]);

    await undo();
    expect(otherLines()).toEqual(["x.png✓ 2"]);
    await undo();
    expect(treeLines()).toContain("a.png✓ 2");
  });

  it("remove an other image from the project, with its panels, in one undo step", async () => {
    await start(figureOf(["/old/x.png", "/old/y.png"], ["/old/x.png"]));
    await choose(fileRow("x.png"), "Remove from project");
    expect(otherLines()).toEqual(["y.png✓"]);
    expect(screen.getByTestId("browse-zone-0-0")).toBeTruthy();
    await undo();
    expect(otherLines()).toEqual(["x.png✓", "y.png✓"]);
  });

  it("act on every selected file, and give the number", async () => {
    await start(figureOf(["/pics/a.png", "/pics/b.png", "/old/x.png"]));
    fireEvent.click(fileRow("a.png"));
    fireEvent.click(fileRow("x.png"), { shiftKey: true });
    rightClick(fileRow("b.png"));
    expect(items()).toEqual([
      "Place 4 files in empty panels",
      "Show next of 3 files in figure",
      "Remove 3 files from figure",
      "Show 4 files in Finder",
    ]);
    fireEvent.click(item("Show 4 files in Finder"));
    expect(showInFolder.mock.calls.map(([path]) => path)).toEqual([
      "/pics/a.png",
      "/pics/b.png",
      "/pics/c.png",
      "/old/x.png",
    ]);
    await choose(fileRow("b.png"), "Remove 3 files from figure");
    expect(treeLines()).toEqual(["pics", "sub", "a.png", "b.png", "c.png"]);
    expect(otherLines()).toEqual(["x.png×"]);
    await undo();
    expect(treeLines()).toContain("b.png✓");
    expect(otherLines()).toEqual(["x.png✓"]);
  });

  it("say so when only one of the selected files is in the figure", async () => {
    await start(figureOf(["/pics/a.png"]));
    fireEvent.click(fileRow("a.png"));
    fireEvent.click(fileRow("b.png"), { metaKey: true });
    rightClick(fileRow("b.png"));
    expect(items()).toContain("Remove 1 file from figure");
  });

  it("remove every selected other image from the project", async () => {
    await start(figureOf(["/old/x.png"], ["/old/y.png", "/old/z.png"]));
    fireEvent.click(fileRow("x.png"));
    fireEvent.click(fileRow("y.png"), { metaKey: true });
    await choose(fileRow("y.png"), "Remove 2 files from project");
    expect(otherLines()).toEqual(["z.png×"]);
    await undo();
    expect(otherLines()).toEqual(["x.png✓", "y.png×", "z.png×"]);
  });

  it("don't arm the file for the next click on an empty panel", async () => {
    const openImages = vi.fn<MosaicApi["openImages"]>(() =>
      Promise.resolve({ canceled: true }),
    );
    await start(figureOf(["/pics/a.png"]), { openImages });
    const browse = async (at: string) => {
      fireEvent.click(screen.getByTestId(`browse-zone-${at}`));
      await settled();
    };
    await choose(fileRow("b.png"), "Show in Finder");
    expect(isSelected("b.png")).toBe(false);
    await browse("0-1");
    expect(openImages).toHaveBeenCalledTimes(1);

    // Neither one that was selected before, once it is off the figure.
    fireEvent.click(fileRow("a.png"));
    await choose(fileRow("a.png"), "Remove from figure");
    await browse("0-0");
    expect(openImages).toHaveBeenCalledTimes(2);
    expect(treeLines()).toContain("a.png");
  });

  it("keep the selection when another file's menu is closed again", async () => {
    await start(figureOf([]));
    fireEvent.click(fileRow("a.png"));
    rightClick(fileRow("b.png"));
    expect([isSelected("a.png"), isSelected("b.png")]).toEqual([false, true]);
    fireEvent.keyDown(menu()!, { key: "Escape" });
    expect([isSelected("a.png"), isSelected("b.png")]).toEqual([true, false]);
  });

  it("say why a file can't be shown in the Finder", async () => {
    await start(figureOf(["/old/x.png"]));
    showInFolder.mockResolvedValue("x.png is no longer in /old.");
    await choose(fileRow("x.png"), "Show in Finder");
    expect(screen.getByText("x.png is no longer in /old.")).toBeTruthy();
  });

  it("show files and folders in the Finder, and close a folder", async () => {
    await start(figureOf(["/pics/a.png"], ["/old/x.png"]));
    await choose(fileRow("b.png"), "Show in Finder");
    await choose(fileRow("x.png"), "Show in Finder");
    await choose(folderRow("sub"), "Show in Finder");
    expect(showInFolder.mock.calls).toEqual([
      ["/pics/b.png"],
      ["/old/x.png"],
      ["/pics/sub"],
    ]);
    await choose(folderRow("pics"), "Close folder");
    expect(treeLines()).toEqual([]);
    expect(otherLines()).toEqual(["a.png✓", "x.png×"]);
  });

  it("open from the keyboard for the focused row, and give the focus back", async () => {
    await start(figureOf(["/pics/a.png"], ["/old/x.png"]));
    fireEvent.click(screen.getByTestId("panel-0-0"));
    for (const [row, name] of [
      [fileRow("b.png"), "File"],
      [folderRow("pics"), "Folder"],
      [fileRow("x.png"), "Other image"],
    ] as const) {
      row.focus();
      fireEvent.keyDown(row, { key: "F10", shiftKey: true });
      expect(screen.getAllByRole("menu")).toEqual([
        screen.getByRole("menu", { name }),
      ]);
      fireEvent.keyDown(menu()!, { key: "Escape" });
      expect(menu()).toBeNull();
      expect(document.activeElement).toBe(row);
    }
    expect(selectedPanels()).toEqual(["panel-0-0"]);
  });

  it("survive a row that goes away", async () => {
    const disk = await start(figureOf([]));
    rightClick(fileRow("a.png"));
    await disk.change("/pics", ["b.png"]);
    expect(items()[0]).toBe("(Place in first empty panel)");
    fireEvent.click(item("Show in Finder"));
    expect(showInFolder).toHaveBeenCalledWith("/pics/a.png");
    expect(menu()).toBeNull();
  });

  it("open on a row only", async () => {
    await start(figureOf([]));
    const button = filePanel().getByRole("button", { name: "Add images…" });
    expect(rightClick(button)).toBe(true);
    expect(menu()).toBeNull();
    expect(rightClick(fileRow("a.png"))).toBe(false);
  });
});
