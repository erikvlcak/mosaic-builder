// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { MosaicApi } from "../../src/preload/api";
import { App } from "../../src/renderer/App";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { otherImages } from "../../src/renderer/model/other-images";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import { isInside } from "../../src/renderer/model/paths";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import {
  copyWith,
  fakeDisk,
  type FakeFolders,
  filePanel,
  fileRow,
  openedImage,
  openInApp,
  otherLines,
  projectOf,
  sendDrag,
  settled,
  stubApi,
  stubBrowser,
  treeLines,
} from "../helpers/app";
import { image } from "../helpers/figures";
import { item, renderMenu } from "../helpers/menus";

/** An image of the project, with the file `path`. */
const from = (id: string, path: string): ImagePoolItem => ({
  ...image(id),
  filename: path.split("/").at(-1)!,
  filePath: path,
});

/** The images, the first ones in the first panels. */
function figureOf(pool: ImagePoolItem[], placed: number): FigureState {
  const blank = initialFigureState();
  return {
    ...blank,
    pool,
    panels: blank.panels.map((p, i) =>
      i < placed
        ? { ...p, imageId: pool[i]!.id, transform: DEFAULT_TRANSFORM }
        : p,
    ),
  };
}

describe("otherImages", () => {
  it("has one entry for each file that isn't in the tree, in the pool's order", () => {
    const state = figureOf(
      [
        from("1", "/old/b.png"),
        from("2", "/pics/in.png"),
        from("3", "/old/a\u0301.png"),
        from("4", "/old/b.png"),
        from("5", "/old/\u00e1.png"),
      ],
      3,
    );
    const isIn =
      (...folders: string[]) =>
      (path: string) =>
        folders.some((folder) => isInside(folder, path));
    expect(otherImages(state.pool, isIn("/pics"))).toEqual([
      {
        path: "/old/b.png",
        name: "b.png",
        mime: "image/png",
        imageIds: ["1", "4"],
      },
      {
        path: "/old/a\u0301.png",
        name: "a\u0301.png",
        mime: "image/png",
        imageIds: ["3", "5"],
      },
    ]);
    expect(otherImages(state.pool, isIn("/pics", "/old"))).toEqual([]);
  });
});

describe("Other images", () => {
  stubBrowser();

  const readPaths: MosaicApi["readPaths"] = (paths) =>
    Promise.resolve({
      folders: [],
      files: paths.map(openedImage),
      refused: [],
    });

  /** What the project is saved with. */
  async function savedPaths(): Promise<string[]> {
    fireEvent.click(screen.getByTestId("save-project"));
    await settled();
    return saveProject.mock.lastCall![0].file.state.pool.map((i) => i.filePath);
  }
  const saveProject = vi.fn<MosaicApi["saveProject"]>(() =>
    Promise.resolve({ ok: false, reason: "canceled" }),
  );

  /** What the open dialog answers. */
  let picked: string[] = [];
  const openImages: MosaicApi["openImages"] = () =>
    Promise.resolve({
      canceled: false,
      files: picked.map(openedImage),
      refused: [],
    });

  async function start(
    figure: FigureState,
    more: Partial<MosaicApi> = {},
  ): Promise<ReturnType<typeof fakeDisk>> {
    const disk = fakeDisk({ "/pics": ["a.png", "b.png"] });
    await openInApp(figure, {
      ...disk.api,
      readPaths,
      saveProject,
      openImages,
      ...more,
    });
    return disk;
  }

  /** Picks these files with "Add images…". */
  async function add(...paths: string[]): Promise<void> {
    picked = paths;
    fireEvent.click(filePanel().getByRole("button", { name: "Add images…" }));
    await settled();
  }

  const isHighlighted = (name: string) =>
    fileRow(name).getAttribute("aria-current") === "true";
  const isSelected = (name: string) =>
    fileRow(name).getAttribute("aria-pressed") === "true";
  async function undo(): Promise<void> {
    fireEvent.click(screen.getByTestId("undo-btn"));
    await settled();
  }

  it("move into the tree with their folder, and are listed once (B14)", async () => {
    const pool = [from("1", "/pics/a.png"), from("2", "/pics/b.png")];
    const disk = await start(figureOf(pool, 1));
    expect(otherLines()).toEqual(["a.png✓", "b.png×"]);

    await disk.open("/pics");
    expect(treeLines()).toEqual(["pics", "a.png✓", "b.png"]);
    expect(filePanel().queryByText("Other images")).toBeNull();

    fireEvent.pointerDown(fileRow("a.png"));
    await add("/pics/b.png", "/pics/a.png");
    expect(treeLines()).toEqual(["pics", "a.png✓", "b.png"]);
    expect(filePanel().queryByText("Other images")).toBeNull();
    expect([isHighlighted("a.png"), isHighlighted("b.png")]).toEqual([
      false,
      true,
    ]);
    expect(await savedPaths()).toEqual(["/pics/a.png"]);
  });

  it("gets a placed image whose file is gone from its open folder (D16)", async () => {
    const pool = [from("1", "/pics/a.png"), from("2", "/pics/sub/c.png")];
    const disk = await start(figureOf(pool, 2));
    await disk.change("/pics", ["sub/", "a.png", "b.png"]);
    await disk.open("/pics");
    expect(otherLines()).toEqual([]);
    await disk.change("/pics", ["b.png"]);
    expect(otherLines()).toEqual(["a.png✓", "c.png✓"]);
    await disk.change("/pics", ["sub/", "a.png", "b.png"]);
    expect(otherLines()).toEqual([]);
    expect(treeLines()).toEqual(["pics", "sub✓ 1", "a.png✓", "b.png"]);
  });

  it("get a file that is known to be gone while its folder is collapsed, which doesn't count it", async () => {
    const disk = await start(
      figureOf([from("1", "/pics/sub/x.png"), from("2", "/pics/a.png")], 2),
      {
        loadWorkingCopy: (path) =>
          Promise.resolve(
            path === "/pics/a.png"
              ? copyWith(openedImage(path))
              : { ok: false, reason: "missing", message: "it is gone" },
          ),
      },
    );
    await disk.change("/pics", ["sub/", "a.png"]);
    await disk.open("/pics");
    expect(treeLines()).toEqual(["pics", "sub", "a.png✓"]);
    expect(otherLines()).toEqual(["x.png✓"]);
  });

  it("get no file that an opened project found in a folder read before", async () => {
    const disk = fakeDisk({ "/pics": ["first.png"] });
    const project = projectOf(figureOf([from("1", "/pics/second.png")], 1));
    const folders = [{ path: "/pics", expanded: [] }];
    const chooseInMenu = stubApi({
      ...disk.api,
      loadProject: () => Promise.resolve({ ...project, folders }),
    });
    render(<App />);
    await disk.open("/pics");
    fireEvent.click(filePanel().getByRole("button", { name: /^pics/ }));
    await settled();
    await chooseInMenu("menu:open");
    expect(treeLines()).toEqual(["pics✓ 1"]);
    expect(otherLines()).toEqual([]);
  });

  it("open every subfolder that holds an added file", async () => {
    const disk = await start(figureOf([], 0));
    await disk.change("/pics", ["s1/", "s2/"]);
    await disk.change("/pics/s1", ["a.png"]);
    await disk.change("/pics/s2", ["c.png", "d.png"]);
    await disk.open("/pics");
    await add("/pics/s1/a.png", "/pics/s2/c.png", "/pics/s2/d.png");
    expect(treeLines()).toEqual([
      "pics",
      "s1",
      "a.png",
      "s2",
      "c.png",
      "d.png",
    ]);
    expect(isHighlighted("a.png")).toBe(true);
  });

  it("get none while the folders of a project are read for the first time", async () => {
    let answer = () => {};
    const { api } = fakeDisk({ "/pics": ["a.png"] });
    const project = projectOf(figureOf([from("1", "/pics/a.png")], 1));
    const folders = [{ path: "/pics", expanded: ["."] }];
    await openInApp(initialFigureState(), {
      ...api,
      loadProject: () => Promise.resolve({ ...project, folders }),
      listFolder: (folder) =>
        new Promise((resolve) => {
          answer = () => void api.listFolder(folder).then(resolve);
        }),
    });
    expect([treeLines(), otherLines()]).toEqual([["pics"], []]);
    answer();
    await settled();
    expect([treeLines(), otherLines()]).toEqual([["pics", "a.png✓"], []]);
  });

  it("get a file added from a hidden folder, which stays unread", async () => {
    const disk = await start(figureOf([], 0));
    await disk.open("/pics");
    await add("/pics/.raw/x.png");
    expect(otherLines()).toEqual(["x.png×"]);
    expect(isHighlighted("x.png")).toBe(true);
    expect(await savedPaths()).toEqual(["/pics/.raw/x.png"]);
    expect(disk.watched).toEqual(["/pics"]);
    expect(disk.listed).not.toContain("/pics/.raw");
  });

  it("get what is added from elsewhere, each file once, in one undo step", async () => {
    await start(figureOf([from("1", "/old/placed.png")], 1));
    await add("/old/new.png", "/old/placed.png", "/old/too.png");
    expect(otherLines()).toEqual(["placed.png✓", "new.png×", "too.png×"]);
    expect(isHighlighted("new.png")).toBe(true);

    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    await add("/old/too.png");
    expect(scroll.mock.contexts).toEqual([fileRow("too.png").closest("li")]);
    expect(otherLines()).toEqual(["placed.png✓", "new.png×", "too.png×"]);
    expect([isHighlighted("new.png"), isHighlighted("too.png")]).toEqual([
      false,
      true,
    ]);
    // Once more without a press, as with the keyboard: the list can have been
    // scrolled away since.
    await add("/old/too.png");
    expect(scroll).toHaveBeenCalledTimes(2);
    await undo();
    expect(otherLines()).toEqual(["placed.png✓"]);
  });

  it("leave the project with their ×, all copies of the file at once (B14)", async () => {
    const pool = [
      from("1", "/old/a.png"),
      from("2", "/old/a.png"),
      from("3", "/old/b.png"),
    ];
    await start(figureOf(pool, 0));
    const remove = () =>
      filePanel().getByRole("button", { name: "Remove a.png from project" });
    fireEvent.click(remove());
    expect(otherLines()).toEqual(["b.png×"]);
    expect(await savedPaths()).toEqual(["/old/b.png"]);
    await undo();
    expect(otherLines()).toEqual(["a.png×", "b.png×"]);
  });

  it("are selected and placed together with the tree's files, in the order on screen", async () => {
    const pool = [from("1", "/old/x.png"), from("2", "/old/y.png")];
    const disk = await start(figureOf(pool, 0));
    await disk.open("/pics");
    fireEvent.click(fileRow("x.png"));
    fireEvent.click(fileRow("b.png"), { shiftKey: true });
    expect(["a.png", "b.png", "x.png", "y.png"].map(isSelected)).toEqual([
      false,
      true,
      true,
      false,
    ]);
    fireEvent.keyDown(fileRow("x.png"), { key: "Enter" });
    await settled();
    expect(treeLines()).toEqual(["pics", "a.png", "b.png✓"]);
    expect(otherLines()).toEqual(["x.png✓", "y.png×"]);
    fireEvent.click(screen.getByTestId("panel-0-1"));
    expect([isHighlighted("b.png"), isHighlighted("x.png")]).toEqual([
      false,
      true,
    ]);
    // The image that waited was placed, not a second copy of it.
    expect((await savedPaths()).sort()).toEqual([
      "/old/x.png",
      "/old/y.png",
      "/pics/b.png",
    ]);
  });

  /** Picks these files for an empty panel. */
  async function pickFor(at: string, ...paths: string[]): Promise<void> {
    picked = paths;
    fireEvent.click(screen.getByTestId(`browse-zone-${at}`));
    await settled();
  }

  it("get the files that were picked for an empty panel and didn't fit (B-keep2)", async () => {
    const disk = await start(figureOf([from("1", "/old/y.png")], 0));
    await disk.open("/pics");
    await pickFor("1-1", "/old/x.png", "/old/z.png");
    expect(otherLines()).toEqual(["y.png×", "x.png✓", "z.png×"]);
    expect(
      screen.getByText(
        "No empty panels after this one: 1 image is in Other images.",
      ),
    ).toBeTruthy();
    await pickFor("1-0", "/pics/a.png", "/pics/b.png");
    expect(treeLines()).toEqual(["pics", "a.png✓", "b.png"]);
    expect(
      screen.getByText(
        "No empty panels after this one: 1 image was not placed.",
      ),
    ).toBeTruthy();
    expect((await savedPaths()).sort()).toEqual([
      "/old/x.png",
      "/old/y.png",
      "/old/z.png",
      "/pics/a.png",
    ]);
  });

  it("get no file that was saved into a collapsed folder and then placed (D16)", async () => {
    const folders: FakeFolders = {
      "/pics": ["sub/", "gone.png"],
      "/pics/sub": ["a.png"],
    };
    const disk = fakeDisk(folders);
    await start(figureOf([from("1", "/pics/gone.png")], 1), disk.api);
    await disk.open("/pics");
    fireEvent.click(filePanel().getByText("sub"));
    await settled();
    fireEvent.click(filePanel().getByText("sub"));
    await disk.change("/pics", ["sub/"]);
    expect(otherLines()).toEqual(["gone.png✓"]);
    folders["/pics/sub"] = ["a.png", "new.png"];
    await pickFor("0-1", "/pics/sub/new.png");
    expect(otherLines()).toEqual(["gone.png✓"]);

    fireEvent.click(filePanel().getByText("pics"));
    await settled();
    expect(otherLines()).toEqual(["gone.png✓"]);
    folders["/pics"] = ["sub/", "newer.png"];
    await pickFor("1-0", "/pics/newer.png");
    expect(otherLines()).toEqual([]);
    fireEvent.click(filePanel().getByText("pics"));
    await settled();
    expect(otherLines()).toEqual(["gone.png✓"]);
  });

  it("an image that waits is placed when it is picked again for a panel", async () => {
    await start(figureOf([from("1", "/old/x.png")], 0));
    await pickFor("0-0", "/old/x.png");
    expect(otherLines()).toEqual(["x.png✓"]);
    expect(await savedPaths()).toEqual(["/old/x.png"]);
  });

  it("files picked for a panel wait for those before them, and leave it to them", async () => {
    let answer = () => {};
    const disk = await start(figureOf([], 0), {
      readPaths: (paths) =>
        new Promise((resolve) => {
          answer = () => void readPaths(paths).then(resolve);
        }),
    });
    await disk.open("/pics");
    fireEvent.keyDown(fileRow("a.png"), { key: "Enter" });
    await pickFor("0-0", "/old/x.png");
    expect(otherLines()).toEqual([]);
    answer();
    await settled();
    fireEvent.click(screen.getByTestId("panel-0-0"));
    expect([isHighlighted("a.png"), isHighlighted("x.png")]).toEqual([
      true,
      false,
    ]);
    fireEvent.click(screen.getByTestId("panel-0-1"));
    expect([isHighlighted("a.png"), isHighlighted("x.png")]).toEqual([
      false,
      true,
    ]);
  });

  it("an image that is placed again has the scale typed for its other copy (D14)", async () => {
    const calibration = {
      unit: "um",
      pixelsPerUnit: 4,
      source: "manual",
    } as const;
    const pool = [
      { ...from("1", "/old/a.png"), calibration },
      from("2", "/old/a.png"),
    ];
    await start(figureOf(pool, 2));
    const second = screen.getByTestId("panel-0-1");
    fireEvent.click(second);
    fireEvent.keyDown(window, { key: "Delete" });
    expect(otherLines()).toEqual(["a.png✓"]);

    const data = new Map<string, string>();
    const dataTransfer = {
      get types() {
        return [...data.keys()];
      },
      setData: (type: string, value: string) => data.set(type, value),
      getData: (type: string) => data.get(type) ?? "",
      effectAllowed: "uninitialized",
      dropEffect: "none",
    };
    fireEvent.dragStart(fileRow("a.png"), { dataTransfer });
    sendDrag("dragOver", second, [597, 153], dataTransfer);
    sendDrag("drop", second, [597, 153], dataTransfer);
    await settled();
    expect(otherLines()).toEqual(["a.png✓ 2"]);
    await savedPaths();
    const saved = saveProject.mock.lastCall![0].file.state.pool;
    expect(saved.map((i) => i.calibration)).toEqual([calibration, calibration]);
  });

  it("can be removed when they can't be read, but not placed (B3)", async () => {
    await start(figureOf([from("1", "/old/bad.png")], 0), {
      loadPreview: () =>
        Promise.resolve({ ok: false, reason: "unreadable", message: "no" }),
    });
    const row = fileRow("bad.png");
    expect(row.getAttribute("aria-disabled")).toBe("true");
    expect(row.getAttribute("draggable")).toBe("false");
    fireEvent.keyDown(row, { key: "Enter" });
    await settled();
    expect(otherLines()).toEqual(["bad.png×"]);
    fireEvent.click(filePanel().getByRole("button", { name: /^Remove bad/ }));
    expect(otherLines()).toEqual([]);
  });
});

it('offers "Show in File Explorer" where there is no Finder', () => {
  const file = "/old/a.png";
  renderMenu({
    target: { kind: "file", path: file },
    start: figureOf([from("1", file)], 1),
    env: { canPlaceFile: () => true, filesOfMenu: (path) => [{ path }] },
    onState: () => {},
  });
  expect(item("Show in File Explorer")).toBeTruthy();
});

describe("the left panel", () => {
  stubBrowser();

  it("says how far the pictures are in one lasting status line", async () => {
    const answers: (() => void)[] = [];
    const pool = [from("1", "/old/a.png"), from("2", "/old/b.png")];
    await openInApp(figureOf(pool, 1), {
      loadWorkingCopy: () =>
        new Promise((resolve) =>
          answers.push(() =>
            resolve({ ok: false, reason: "unreadable", message: "no" }),
          ),
        ),
    });
    const line = filePanel().getByRole("status");
    expect(line.textContent).toBe("Loading 1 of 2…");
    answers[0]!();
    await settled();
    expect(line.textContent).toBe("Loading 2 of 2…");
    answers[1]!();
    await settled();
    expect(line.textContent).toBe("");
    expect(filePanel().getByRole("status")).toBe(line);
  });

  it("and the rest of the screen never say tray (D1)", async () => {
    await openInApp(figureOf([from("1", "/old/a.png")], 1));
    const seen = () =>
      Array.from(document.body.querySelectorAll("*"), (el) => [
        ...Array.from(el.childNodes)
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent),
        ...["title", "aria-label", "placeholder"].map((a) =>
          el.getAttribute(a),
        ),
      ])
        .flat()
        .filter((text) => text !== null && /tray/i.test(text));
    expect(seen()).toEqual([]);
    for (const at of ["0-0", "0-1"]) {
      fireEvent.click(screen.getByTestId(`panel-${at}`));
      expect(seen()).toEqual([]);
    }
  });
});
