// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { MosaicApi } from "../../src/preload/api";
import { App } from "../../src/renderer/App";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import {
  dropFiles,
  fakeDisk,
  filePanel,
  fileRow,
  openedImage,
  openInApp,
  otherLines,
  projectOf,
  sendDrag,
  settled,
  slowReads,
  stubApi,
  stubBrowser,
  treeLines,
} from "../helpers/app";
import { image } from "../helpers/figures";

stubBrowser();

/** Two rows and columns, with `/old/old.png` in the second panel. */
function figure(): FigureState {
  const blank = initialFigureState();
  const old = {
    ...image("old"),
    filename: "old.png",
    filePath: "/old/old.png",
  };
  const panels = blank.panels.map((p, i) =>
    i === 1 ? { ...p, imageId: "old", transform: DEFAULT_TRANSFORM } : p,
  );
  return { ...blank, pool: [old], panels };
}

/** The figure, with the folder `/pics` open. */
async function start(more: Partial<MosaicApi> = {}): Promise<void> {
  const disk = fakeDisk({
    "/pics": ["a.png", "b.png", "c.png", "d.png"],
    "/more": ["m.png"],
    "/last": [],
  });
  await openInApp(figure(), { ...disk.api, ...more });
  await disk.open("/pics");
}

const panel = (at: string) => screen.getByTestId(`panel-${at}`);
const isTarget = (at: string) =>
  panel(at).style.outline.includes("--c-hover-stroke");
const CENTRE: [number, number] = [597, 153];
const LAST: [number, number] = [597, 447];

/** The row of the file that a panel shows is highlighted with the panel. */
function fileIn(at: string): string | null {
  fireEvent.click(panel(at));
  const row = document.querySelector('.file-row[aria-current="true"]');
  return row?.querySelector(".file-row-name")?.textContent ?? null;
}

/** The messages on screen, but for the one that the project was loaded. */
const messages = (): (string | null)[] =>
  Array.from(
    document.querySelectorAll(".toast:not(.toast--success) > span + span"),
    (text) => text.textContent,
  );

describe("images dropped on a panel (B15)", () => {
  it("are placed from there on in one undo step, and the rest go to Other images", async () => {
    await start();
    const paths = ["1", "2", "3", "4", "5"].map((n) => `/new/${n}.png`);
    await dropFiles(panel("0-1"), paths, CENTRE);
    expect(["0-0", "0-1", "1-0", "1-1"].map(fileIn)).toEqual([
      null,
      "1.png",
      "2.png",
      "3.png",
    ]);
    expect(otherLines()).toEqual([
      "old.png×",
      "1.png✓",
      "2.png✓",
      "3.png✓",
      "4.png×",
      "5.png×",
    ]);
    expect(messages()).toEqual([
      "No empty panels after this one: 2 images are in Other images.",
    ]);
    fireEvent.click(screen.getByTestId("undo-btn"));
    expect(otherLines()).toEqual(["old.png✓"]);
  });

  it.each([
    [["/new/2.png"], "1 image is in Other images."],
    [["/pics/b.png"], "1 image was not placed."],
    // Each sentence has to be true for all of them.
    [["/pics/b.png", "/new/2.png"], "2 images were not placed."],
    // Finder's list can have a folder and what is in it selected.
    [["/more", "/more/m.png"], "1 image was not placed."],
  ])("say where %j are, which don't fit", async (rest, message) => {
    await start();
    await dropFiles(panel("1-1"), ["/new/1.png", ...rest], LAST);
    expect(fileIn("1-1")).toBe("1.png");
    expect(messages()).toEqual([`No empty panels after this one: ${message}`]);
  });

  it("say that there is no room after this one when earlier panels are empty", async () => {
    await start();
    await dropFiles(panel("1-1"), ["/pics/a.png", "/pics/b.png"], LAST);
    expect(messages()).toEqual([
      "No empty panels after this one: 1 image was not placed.",
    ]);
  });

  it("go to Other images when the panel goes away meanwhile, with a message", async () => {
    const reads = slowReads();
    await start({ readPaths: reads.readPaths });
    await dropFiles(panel("1-1"), ["/new/1.png"], LAST);
    const rows = screen.getByTestId("grid-rows-input");
    fireEvent.change(rows, { target: { value: "1" } });
    fireEvent.blur(rows);
    expect(screen.queryByTestId("panel-1-1")).toBeNull();
    await reads.answer();
    expect(otherLines()).toEqual(["old.png✓", "1.png×"]);
    expect(messages()).toEqual([
      "The panel is gone: 1 image is in Other images.",
    ]);
  });

  it("are placed while a menu is open, which closes (F-4.11)", async () => {
    await start();
    fireEvent.contextMenu(panel("0-0"), { clientX: 203, clientY: 153 });
    const layer = screen.getByRole("menu").parentElement!;
    fireEvent.dragEnter(layer, { dataTransfer: { types: ["Files"] } });
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

describe("dropped on the top bar or the tabs", () => {
  it.each([
    ["the top bar", () => screen.getByText("Mosaic Builder")],
    ["a tab", () => screen.getByRole("tab", { selected: true })],
  ])("%s: a folder opens and an image joins the project", async (_, target) => {
    await start();
    expect(await dropFiles(target(), ["/more", "/new/1.png"])).toBe("copy");
    expect(treeLines()).toContain("m.png");
    expect(otherLines()).toEqual(["old.png✓", "1.png×"]);
  });
});

describe("a project that opens while a dropped file is read", () => {
  it("gets a tab of its own, and the file stays in the figure it was dropped on", async () => {
    const reads = slowReads();
    const chooseInMenu = stubApi({
      readPaths: reads.readPaths,
      loadProject: () => Promise.resolve(projectOf(figure())),
    });
    render(<App />);
    await dropFiles(panel("0-1"), ["/new/1.png"], CENTRE);
    await chooseInMenu("menu:open");
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    await reads.answer();
    expect(otherLines()).toEqual(["old.png✓"]);
    fireEvent.click(screen.getAllByRole("tab")[0]!);
    expect(otherLines()).toEqual(["1.png✓"]);
  });

  it("is loaded again without the file, and a message says so", async () => {
    const reads = slowReads();
    let version = "v1";
    const chooseInMenu = stubApi({
      readPaths: reads.readPaths,
      loadProject: () => Promise.resolve({ ...projectOf(figure()), version }),
      confirmReload: () => Promise.resolve(true),
    });
    render(<App />);
    await chooseInMenu("menu:open");
    await dropFiles(panel("0-1"), ["/new/1.png"], CENTRE);
    version = "v2";
    await chooseInMenu("menu:open");
    await reads.answer();
    expect(otherLines()).toEqual(["old.png✓"]);
    expect(messages()).toContain(
      "The project was loaded while images were still being read. They were not placed.",
    );
  });
});

describe("dropped elsewhere in the document", () => {
  it("images go to Other images, or are shown in the tree when their folder is open (B15)", async () => {
    await start();
    await dropFiles(screen.getByTestId("hint-bar"), ["/new/1.png"]);
    expect(otherLines()).toEqual(["old.png✓", "1.png×"]);
    // The gutter, too.
    await dropFiles(
      screen.getByTestId("annotation-layer"),
      ["/new/2.png"],
      [400, 100],
    );
    expect(otherLines()).toEqual(["old.png✓", "1.png×", "2.png×"]);

    await dropFiles(filePanel().getByText("Other images"), ["/pics/b.png"]);
    expect(otherLines()).toEqual(["old.png✓", "1.png×", "2.png×"]);
    expect(fileRow("b.png").getAttribute("aria-current")).toBe("true");
    expect(messages()).toEqual([]);
  });

  it("a file on a number field is an image like any other, and opens no window (B19)", async () => {
    await start();
    const rows = screen.getByTestId("grid-rows-input");
    expect(await dropFiles(rows, ["/new/1.png"])).toBe("copy");
    expect(otherLines()).toEqual(["old.png✓", "1.png×"]);
    // Words and links still go into the field.
    const words = { types: ["text/plain"], getData: () => "" };
    expect(sendDrag("dragOver", rows, [0, 0], words)).toBe(true);
    expect(sendDrag("drop", rows, [0, 0], words)).toBe(true);
  });
});

describe("dropped folders", () => {
  it("open in the tree and place nothing, the last one highlighted (B15)", async () => {
    await start();
    await dropFiles(panel("0-0"), ["/last", "/more"], [203, 153]);
    expect(treeLines().slice(5)).toEqual([
      "last",
      "No images here",
      "more",
      "m.png",
    ]);
    const highlighted = document.querySelector('[aria-current="true"]');
    expect(highlighted?.textContent).toBe("more");
    expect(otherLines()).toEqual(["old.png✓"]);
    expect(messages()).toEqual([]);
  });
});

describe("what can't be used", () => {
  it("is refused in one message for the whole drop, and the rest is used (B15)", async () => {
    const readPaths = vi.fn<MosaicApi["readPaths"]>(() =>
      Promise.resolve({
        folders: ["/more"],
        files: [
          { ...openedImage("/new/1.png"), pages: 3 },
          openedImage("/new/2.png"),
        ],
        refused: ["notes.docx is not a PNG, JPEG or TIFF image."],
      }),
    );
    await start({
      readPaths,
      // A picture dragged out of a browser or a mail has no place on the disk.
      pathOfFile: (file) => (file.name === "web.png" ? "" : file.name),
    });
    const paths = ["/new/notes.docx", "/more", "/new/1.png", "/new/2.png"];
    await dropFiles(panel("1-1"), ["web.png", ...paths], LAST);
    expect(readPaths).toHaveBeenCalledWith(paths);
    expect(messages()).toEqual([
      "web.png could not be opened: it has to be saved on this computer first.\n" +
        "notes.docx is not a PNG, JPEG or TIFF image.",
      "No empty panels after this one: 1 image is in Other images.\n" +
        "1.png has 3 pages. Only the first one is used.",
    ]);
    expect(fileIn("1-1")).toBe("1.png");
    expect(treeLines()).toContain("more");
  });
});

describe("the panel under a file from another app", () => {
  const files = { types: ["Files"], files: [], dropEffect: "none" };
  const frame = () =>
    act(() => new Promise<void>((done) => requestAnimationFrame(() => done())));
  async function over(target: Element): Promise<void> {
    sendDrag("dragOver", target, CENTRE, files);
    await frame();
  }

  it("is highlighted until the drag leaves the window or is over (B16)", async () => {
    await start();
    await over(panel("0-1"));
    expect(isTarget("0-1")).toBe(true);
    sendDrag("dragLeave", panel("0-1"), [0, 0], files);
    await frame();
    expect(isTarget("0-1")).toBe(false);

    // No event says that the drag is over: the pointer moves again.
    await over(panel("0-1"));
    fireEvent.pointerMove(panel("0-0"));
    await frame();
    expect(isTarget("0-1")).toBe(false);

    await over(panel("0-1"));
    await dropFiles(panel("0-1"), ["/new/notes.docx"], CENTRE);
    expect(isTarget("0-1")).toBe(false);
  });

  it("is not highlighted after a drag that enters a panel and leaves the window within one frame (B16)", async () => {
    await start();
    sendDrag("dragOver", panel("0-1"), CENTRE, files);
    sendDrag("dragLeave", panel("0-1"), [0, 0], files);
    await frame();
    await frame();
    expect(isTarget("0-1")).toBe(false);
  });
});

describe("a drop has no effect", () => {
  it("behind an open window", async () => {
    await start({
      loadProject: () =>
        Promise.resolve({
          ...projectOf(figure()),
          missing: [
            { imageId: "old", filename: "old.png", attemptedPaths: [] },
          ],
        }),
    });
    const relink = screen.getByTestId("relink-modal");
    expect(await dropFiles(relink, ["/new/1.png"])).toBe("none");
    expect(await dropFiles(panel("0-0"), ["/new/1.png"], [203, 153])).toBe(
      "none",
    );
    expect(otherLines()).toEqual(["old.png✓"]);
  });

  it("on another tab or an earlier drop, however long the files take (B-keep7)", async () => {
    const answers = new Map<string, () => void>();
    await start({
      readPaths: (paths) =>
        new Promise((resolve) => {
          answers.set(paths[0]!, () =>
            resolve({
              folders: [],
              files: paths.map(openedImage),
              refused: [],
            }),
          );
        }),
    });
    await dropFiles(panel("0-1"), ["/new/slow.png"], CENTRE);
    await dropFiles(panel("0-1"), ["/new/quick.png"], CENTRE);
    fireEvent.click(screen.getByTestId("new-project"));
    answers.get("/new/quick.png")!();
    await settled();
    answers.get("/new/slow.png")!();
    await settled();
    expect(otherLines()).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Close Untitled" }));
    await settled();
    expect(fileIn("0-1")).toBe("quick.png");
    expect(otherLines()).toEqual(["old.png×", "slow.png×", "quick.png✓"]);
  });
});
