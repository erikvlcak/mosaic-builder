// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import type { MosaicApi } from "../../src/preload/api";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import {
  fakeDisk,
  filePanel,
  fileRow,
  openedImage,
  openInApp,
  sendDrag,
  settled,
  slowReads,
  stubBrowser,
  treeLines,
} from "../helpers/app";
import { image, label } from "../helpers/figures";

stubBrowser();

const BLANK = initialFigureState();

/** Two rows and columns, with these images in the given panels. */
function figureOf(images: Record<number, ImagePoolItem> = {}): FigureState {
  return {
    ...BLANK,
    pool: Object.values(images),
    panels: BLANK.panels.map((p, i) => {
      const imageId = images[i]?.id;
      return imageId === undefined
        ? p
        : { ...p, imageId, transform: DEFAULT_TRANSFORM };
    }),
  };
}

const fileOf = (name: string): ImagePoolItem => ({
  ...image(name),
  filename: name,
  filePath: `/pics/${name}`,
});

const readAll: MosaicApi["readPaths"] = (paths) =>
  Promise.resolve({ folders: [], files: paths.map(openedImage), refused: [] });

/** Opens the figure with the folder `/pics` and these files in the tree. */
async function start(
  names: string[],
  figure = figureOf(),
  more: Partial<MosaicApi> = {},
) {
  const disk = fakeDisk({ "/pics": names });
  await openInApp(figure, { ...disk.api, readPaths: readAll, ...more });
  await disk.open("/pics");
  return disk;
}

const panel = (at: string) => screen.getByTestId(`panel-${at}`);
const browseZone = (at: string) => screen.getByTestId(`browse-zone-${at}`);
const isOccupied = (at: string) => panel(at).dataset.interactive === "panel";
const isTarget = (at: string) =>
  panel(at).style.outline.includes("--c-hover-stroke");
const isSelected = (name: string) =>
  fileRow(name).getAttribute("aria-pressed") === "true";

/** What a browser sends for one. */
function doubleClick(name: string, keys: { metaKey?: boolean } = {}): void {
  fireEvent.click(fileRow(name), { ...keys, detail: 1 });
  fireEvent.click(fileRow(name), { ...keys, detail: 2 });
  fireEvent.doubleClick(fileRow(name), { ...keys, detail: 2 });
}

/** The file that a panel shows: its row is highlighted with the panel. */
function fileIn(at: string): string | null {
  fireEvent.click(panel(at));
  const row = document.querySelector('.file-row[aria-current="true"]');
  return row?.querySelector(".file-row-name")?.textContent ?? null;
}

const CENTRES: Record<string, [number, number]> = {
  "0-0": [203, 153],
  "0-1": [597, 153],
  "1-0": [203, 447],
  "1-1": [597, 447],
};

/** One to render what is under the pointer, and one to paint it. */
async function twoFrames(): Promise<void> {
  const frame = () =>
    new Promise<void>((done) => requestAnimationFrame(() => done()));
  await act(frame);
  await act(frame);
}

/** Starts to drag `source`. `over` and `drop` take a point of the figure. */
function dragFrom(source: Element) {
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
  fireEvent.dragStart(source, { dataTransfer });
  return {
    async over(target: Element, point: [number, number]): Promise<string> {
      sendDrag("dragOver", target, point, dataTransfer);
      await twoFrames();
      return dataTransfer.dropEffect;
    },
    /** Out of the window. */
    async leave(target: Element): Promise<void> {
      sendDrag("dragLeave", target, [0, 0], dataTransfer);
      await twoFrames();
    },
    async drop(target: Element, point: [number, number]): Promise<void> {
      sendDrag("drop", target, point, dataTransfer);
      fireEvent.dragEnd(source);
      await settled();
    },
  };
}

async function dragToPanel(source: Element, at: string): Promise<void> {
  const drag = dragFrom(source);
  await drag.over(panel(at), CENTRES[at]!);
  await drag.drop(panel(at), CENTRES[at]!);
}

describe("dragging files from the tree", () => {
  it("adds a file as often as it is dropped, with the scale typed for it (B11)", async () => {
    const calibration = {
      unit: "um",
      pixelsPerUnit: 4,
      source: "manual",
    } as const;
    const saveProject = vi.fn<MosaicApi["saveProject"]>(() =>
      Promise.resolve({ ok: false, reason: "canceled" }),
    );
    await start(
      ["a.png"],
      figureOf({ 0: { ...fileOf("a.png"), calibration } }),
      { saveProject },
    );
    await dragToPanel(fileRow("a.png"), "1-1");
    expect(treeLines()).toEqual(["pics", "a.png✓ 2"]);
    expect([isOccupied("0-0"), isOccupied("1-1")]).toEqual([true, true]);

    fireEvent.click(screen.getByTestId("save-project"));
    await settled();
    const { pool } = saveProject.mock.calls[0]![0].file.state;
    expect(pool.map((item) => item.calibration)).toEqual([
      calibration,
      calibration,
    ]);
  });

  it("places the selected files from the panel on, and says how many didn't fit (B13)", async () => {
    const names = ["img1.png", "img2.png", "img3.png", "img4.png", "old.png"];
    await start(names, figureOf({ 1: fileOf("old.png") }));
    fireEvent.click(fileRow("img4.png"));
    fireEvent.click(fileRow("img1.png"), { shiftKey: true });
    await dragToPanel(fileRow("img3.png"), "0-1");

    expect(["0-1", "1-0", "1-1"].map(fileIn)).toEqual([
      "img1.png",
      "img2.png",
      "img3.png",
    ]);
    expect(isOccupied("0-0")).toBe(false);
    expect(
      screen.getByText(
        "No empty panels after this one: 1 image was not placed.",
      ),
    ).toBeTruthy();

    fireEvent.click(screen.getByTestId("undo-btn"));
    expect(treeLines()).toEqual(["pics", ...names.slice(0, 4), "old.png✓"]);
    expect(fileIn("0-1")).toBe("old.png");
  });

  it("drags an unselected file alone, and selects it", async () => {
    await start(["a.png", "b.png"]);
    fireEvent.click(fileRow("a.png"));
    const drag = dragFrom(fileRow("b.png"));
    expect([isSelected("a.png"), isSelected("b.png")]).toEqual([false, true]);
    await drag.drop(panel("0-0"), CENTRES["0-0"]!);
    expect(treeLines()).toEqual(["pics", "a.png", "b.png✓"]);
    expect(isSelected("b.png")).toBe(false);
  });

  it("drops on the panel under the pointer, whatever lies over it, and nowhere else", async () => {
    const figure = figureOf({ 0: fileOf("old.png") });
    await start(["a.png"], { ...figure, annotations: [label("t", 100, 100)] });
    fireEvent.click(panel("0-0"));
    const over = (target: Element, point: [number, number]) =>
      dragFrom(fileRow("a.png")).over(target, point);
    const handle = screen.getByTestId("corner-handle-br");
    expect(await over(handle, [393, 293])).toBe("copy");
    expect(await over(screen.getByTestId("anno-hit-t"), [101, 101])).toBe(
      "copy",
    );
    // A gutter, and a panel's place that the properties lie over.
    expect(await over(screen.getByTestId("annotation-layer"), [400, 100])).toBe(
      "none",
    );
    const properties = screen.getByTestId("properties-panel");
    expect(await over(properties, CENTRES["0-1"]!)).toBe("none");

    const drag = dragFrom(fileRow("a.png"));
    await drag.over(panel("0-1"), CENTRES["0-1"]!);
    expect(isTarget("0-1")).toBe(true);
    await drag.leave(panel("0-1"));
    expect(isTarget("0-1")).toBe(false);
    await drag.drop(properties, CENTRES["0-1"]!);
    expect(treeLines()).toEqual(["pics", "a.png"]);
    await dragFrom(fileRow("a.png")).drop(handle, [393, 293]);
    expect(treeLines()).toEqual(["pics", "a.png✓"]);
  });

  it("draws the figure with the file in it while it is over a panel (B11)", async () => {
    const picture = { width: 480, height: 240, close: vi.fn() };
    vi.stubGlobal("createImageBitmap", (from: unknown) =>
      Promise.resolve(from instanceof Blob ? picture : { close: () => {} }),
    );
    /** The picture and where it was last drawn. */
    let drawn: { picture: unknown; clip: number[] }[] = [];
    let clip: number[] = [];
    const context: object = new Proxy(
      {
        clearRect: () => {},
        fillRect: () => {},
        rect: (...area: number[]) => (clip = area),
        drawImage: (from: unknown) => drawn.push({ picture: from, clip }),
        measureText: () => ({ width: 0 }),
      } as Record<string | symbol, unknown>,
      { get: (target, key) => target[key] ?? (() => {}) },
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      context as CanvasRenderingContext2D,
    );

    const disk = await start(["a.png"]);
    const drag = dragFrom(fileRow("a.png"));
    await settled();
    expect(drawn).toEqual([]);
    await drag.over(panel("0-1"), CENTRES["0-1"]!);
    const { left, top, width, height } = panel("0-1").style;
    expect(drawn.at(-1)).toEqual({
      picture,
      clip: [left, top, width, height].map(parseFloat),
    });
    expect(treeLines()).toEqual(["pics", "a.png"]);

    // Its row goes away with the file, so no `dragend` comes.
    await disk.change("/pics", []);
    expect(picture.close).not.toHaveBeenCalled();
    drawn = [];
    fireEvent.pointerMove(window);
    await twoFrames();
    expect(picture.close).toHaveBeenCalledTimes(1);
    expect(drawn).toEqual([]);
    expect(isTarget("0-1")).toBe(false);
  });

  it("still moves and swaps images that are dragged on the canvas (B-keep1)", async () => {
    await start(
      ["a.png", "b.png"],
      figureOf({ 0: fileOf("a.png"), 1: fileOf("b.png") }),
    );
    await dragToPanel(panel("0-0"), "0-1");
    expect([fileIn("0-0"), fileIn("0-1")]).toEqual(["b.png", "a.png"]);
    await dragToPanel(panel("0-0"), "1-1");
    expect(isOccupied("0-0")).toBe(false);
    expect(fileIn("1-1")).toBe("b.png");
    expect(treeLines()).toEqual(["pics", "a.png✓", "b.png✓"]);
  });
});

describe("placing files without a drag (B11)", () => {
  it("places the selected files with a click on an empty panel, and only selects an occupied one", async () => {
    await start(["a.png", "b.png"], figureOf({ 0: fileOf("b.png") }));
    fireEvent.click(fileRow("a.png"));
    expect(fileIn("0-0")).toBe("b.png");
    expect(isSelected("a.png")).toBe(true);

    fireEvent.click(browseZone("1-0"));
    await settled();
    expect(panel("1-0").dataset.mode).toBe("selected");
    expect(fileIn("1-0")).toBe("a.png");
    expect(isSelected("a.png")).toBe(false);
  });

  it("places with Enter into the first empty panel", async () => {
    await start(["a.png", "b.png", "c.png"], figureOf({ 0: fileOf("c.png") }));
    fireEvent.click(fileRow("a.png"));
    fireEvent.click(fileRow("b.png"), { metaKey: true });
    fireEvent.keyDown(fileRow("b.png"), { key: "Enter" });
    fireEvent.keyDown(fileRow("b.png"), { key: "Enter", repeat: true });
    await settled();
    expect([fileIn("0-1"), fileIn("1-0")]).toEqual(["a.png", "b.png"]);

    // Not selected: this file alone.
    fireEvent.click(fileRow("a.png"));
    fireEvent.keyDown(fileRow("c.png"), { key: "Enter" });
    await settled();
    expect(fileIn("1-1")).toBe("c.png");
    fireEvent.keyDown(fileRow("a.png"), { key: "Enter" });
    await settled();
    expect(
      screen.getByText("Not enough empty panels: 1 image was not placed."),
    ).toBeTruthy();
  });

  it("places once with a double-click, and not at all with ⌘ held", async () => {
    await start(["a.png"]);
    doubleClick("a.png", { metaKey: true });
    await settled();
    expect(treeLines()).toEqual(["pics", "a.png"]);
    expect(isSelected("a.png")).toBe(false);

    doubleClick("a.png");
    await settled();
    expect(treeLines()).toEqual(["pics", "a.png✓"]);
    expect(isSelected("a.png")).toBe(false);
  });

  it("places all that were selected with a double-click on one of them", async () => {
    await start(["a.png", "b.png", "c.png"]);
    fireEvent.click(fileRow("a.png"));
    fireEvent.click(fileRow("b.png"), { metaKey: true });
    doubleClick("c.png");
    await settled();
    expect(treeLines()).toEqual(["pics", "a.png", "b.png", "c.png✓"]);

    fireEvent.click(fileRow("a.png"));
    fireEvent.click(fileRow("b.png"), { metaKey: true });
    doubleClick("b.png");
    await settled();
    expect(treeLines()).toEqual(["pics", "a.png✓", "b.png✓", "c.png✓"]);
  });

  it("opens the picker when no file is selected, also after Esc (B-keep2)", async () => {
    const openImages = vi.fn<MosaicApi["openImages"]>(() =>
      Promise.resolve({ canceled: true }),
    );
    const disk = await start(["a.png"], figureOf(), { openImages });
    fireEvent.click(browseZone("0-0"));
    expect(openImages).toHaveBeenCalledTimes(1);
    await settled();

    const row = fileRow("a.png");
    fireEvent.keyDown(row, { key: " " });
    fireEvent.keyUp(row, { key: " " });
    expect(isSelected("a.png")).toBe(true);
    fireEvent.keyDown(row, { key: "Escape" });
    expect(isSelected("a.png")).toBe(false);
    fireEvent.click(browseZone("0-0"));
    expect(openImages).toHaveBeenCalledTimes(2);

    // Neither is one whose folder is collapsed when Esc is pressed.
    const folder = filePanel().getByRole("button", { name: /^pics/ });
    fireEvent.click(fileRow("a.png"));
    fireEvent.click(folder);
    fireEvent.keyDown(document.body, { key: "Escape" });
    fireEvent.click(folder);
    expect(isSelected("a.png")).toBe(false);

    // A selected file that is deleted isn't selected any more.
    fireEvent.click(fileRow("a.png"));
    await disk.change("/pics", []);
    fireEvent.click(browseZone("0-0"));
    expect(openImages).toHaveBeenCalledTimes(3);
  });

  it("neither selects nor places a greyed file (B3)", async () => {
    await start(["a.png", "bad.png", "c.png"], figureOf(), {
      loadPreview: (path) =>
        Promise.resolve(
          path === "/pics/bad.png"
            ? { ok: false, reason: "unreadable", message: "no" }
            : {
                ok: true,
                preview: { width: 9, height: 9, webp: new Uint8Array(1) },
              },
        ),
    });
    const bad = fileRow("bad.png");
    fireEvent.click(bad);
    expect(isSelected("bad.png")).toBe(false);
    fireEvent.keyDown(bad, { key: "Enter" });
    fireEvent.doubleClick(bad);
    await settled();
    expect(treeLines()).toEqual(["pics", "a.png", "bad.png", "c.png"]);

    fireEvent.click(fileRow("a.png"));
    fireEvent.click(fileRow("c.png"), { shiftKey: true });
    fireEvent.keyDown(fileRow("a.png"), { key: "Enter" });
    await settled();
    expect(treeLines()).toEqual(["pics", "a.png✓", "bad.png", "c.png✓"]);
  });

  it("keeps the selected panel's image when Delete is pressed on a file", async () => {
    await start(["a.png"], figureOf({ 0: fileOf("a.png") }));
    fireEvent.click(panel("0-0"));
    fireEvent.keyDown(fileRow("a.png"), { key: "Delete" });
    fireEvent.keyDown(fileRow("a.png"), { key: "Backspace" });
    expect(treeLines()).toEqual(["pics", "a.png✓"]);
  });
});

describe("reading the files", () => {
  it("places in the order of the drops, however long each file takes", async () => {
    const answers: (() => Promise<void>)[] = [];
    await start(["slow.png", "quick.png"], figureOf(), {
      readPaths: (paths) =>
        new Promise((resolve) => {
          answers.push(() => {
            const files = paths.map(openedImage);
            resolve({ folders: [], files, refused: [] });
            return settled();
          });
        }),
    });
    await dragToPanel(fileRow("slow.png"), "0-0");
    await dragToPanel(fileRow("quick.png"), "0-0");
    fireEvent.keyDown(fileRow("slow.png"), { key: "Enter" });
    await answers[1]!();
    await answers[2]!();
    expect(treeLines()).toEqual(["pics", "slow.png", "quick.png"]);
    await answers[0]!();
    expect(fileIn("0-0")).toBe("quick.png");
    expect(fileIn("0-1")).toBe("slow.png");
  });

  describe("when the figure changes meanwhile", () => {
    const setRows = (value: string): void => {
      const rows = screen.getByTestId("grid-rows-input");
      fireEvent.change(rows, { target: { value } });
      fireEvent.blur(rows);
    };
    async function choosePanelItem(at: string, name: string): Promise<void> {
      fireEvent.contextMenu(panel(at), {
        button: 2,
        clientX: CENTRES[at]![0],
        clientY: CENTRES[at]![1] + 60,
      });
      fireEvent.click(screen.getByRole("menuitem", { name }));
      await settled();
    }

    it("isn't placed when its panel is gone, and says so", async () => {
      const reads = slowReads();
      await start(["a.png"], figureOf(), { readPaths: reads.readPaths });
      await dragToPanel(fileRow("a.png"), "1-0");
      setRows("1");
      expect(screen.queryByTestId("panel-1-0")).toBeNull();
      await reads.answer();
      expect(treeLines()).toEqual(["pics", "a.png"]);
      expect(
        screen.getByText("The panel is gone: 1 image was not placed."),
      ).toBeTruthy();
    });

    it("goes into the panel that its own was merged into", async () => {
      const reads = slowReads();
      await start(["a.png"], figureOf(), { readPaths: reads.readPaths });
      await dragToPanel(fileRow("a.png"), "1-1");
      fireEvent.click(panel("1-0"), { shiftKey: true });
      fireEvent.click(panel("1-1"), { shiftKey: true });
      fireEvent.keyDown(document.body, { key: "m" });
      expect(screen.queryByTestId("panel-1-1")).toBeNull();
      await reads.answer();
      expect(fileIn("1-0")).toBe("a.png");
    });

    it("leaves a panel hidden that the user has hidden, and says so", async () => {
      const reads = slowReads();
      await start(["a.png"], figureOf(), { readPaths: reads.readPaths });
      await dragToPanel(fileRow("a.png"), "1-0");
      await choosePanelItem("1-0", "Hide panel");
      await reads.answer();
      expect(treeLines()).toEqual(["pics", "a.png"]);
      expect(
        screen.getByText("The panel is hidden now: 1 image was not placed."),
      ).toBeTruthy();
    });

    it("replaces no image that came into the empty panel, and goes to the next one", async () => {
      const reads = slowReads();
      const figure = figureOf({ 0: fileOf("c.png") });
      await start(["a.png", "c.png"], figure, { readPaths: reads.readPaths });
      await dragToPanel(fileRow("a.png"), "0-1");
      await dragToPanel(panel("0-0"), "0-1");
      await reads.answer();
      expect(["0-0", "0-1", "1-0"].map(fileIn)).toEqual([
        null,
        "c.png",
        "a.png",
      ]);
    });
  });

  it("explains a file that can't be read, and places the others", async () => {
    const readPaths = vi.fn(readAll);
    await start(["a.png", "b.png"], figureOf(), { readPaths });
    readPaths.mockResolvedValueOnce({
      folders: [],
      files: [openedImage("/pics/b.png")],
      refused: ["a.png could not be opened: it is gone."],
    });
    fireEvent.click(fileRow("a.png"));
    fireEvent.click(fileRow("b.png"), { shiftKey: true });
    fireEvent.click(browseZone("0-0"));
    await settled();
    expect(
      screen.getByText("a.png could not be opened: it is gone."),
    ).toBeTruthy();
    expect(fileIn("0-0")).toBe("b.png");

    readPaths.mockRejectedValueOnce(new Error("no helper"));
    fireEvent.keyDown(fileRow("a.png"), { key: "Enter" });
    await settled();
    expect(screen.getByText("no helper")).toBeTruthy();
    fireEvent.keyDown(fileRow("b.png"), { key: "Enter" });
    await settled();
    expect(treeLines()).toEqual(["pics", "a.png", "b.png✓ 2"]);
  });
});
