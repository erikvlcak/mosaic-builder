// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import type {
  FolderEntry,
  MosaicApi,
  OpenedImageDto,
  ReadPathsResult,
} from "../../src/preload/api";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import type { Calibration, ImagePoolItem } from "../../src/renderer/model/pool";
import {
  copyWith,
  dropFiles,
  fakeDisk,
  filePanel,
  fileRow,
  openedImage,
  openInApp,
  otherLines,
  projectOf,
  settled,
  stubBrowser,
  treeLines,
} from "../helpers/app";
import type { LoadedProject } from "../../src/renderer/tabs/useTabs";
import { image } from "../helpers/figures";

stubBrowser();

const scale = (
  pixelsPerUnit: number,
  source: Calibration["source"] = "manual",
): Calibration => ({ unit: "um", pixelsPerUnit, source });

const PATH = "/pics/a.png";

/** The figure with these images in its first panels. */
function figureOf(...pool: ImagePoolItem[]): FigureState {
  const blank = initialFigureState();
  return {
    ...blank,
    pool,
    panels: blank.panels.map((p, i) => {
      const imageId = pool[i]?.id;
      return imageId === undefined
        ? p
        : { ...p, imageId, transform: DEFAULT_TRANSFORM };
    }),
  };
}

const typed = (id = "1"): ImagePoolItem => ({
  ...image(id),
  filename: "a.png",
  filePath: PATH,
  calibration: scale(5),
});

const CHANGED: Partial<OpenedImageDto> = { stamp: { bytes: 2, mtimeMs: 2 } };

/** Opens the figure over a disk on which `write` replaces `a.png`. */
async function start(figure: FigureState, more: Partial<MosaicApi> = {}) {
  const known = figure.pool[0]?.calibration;
  let file: OpenedImageDto = {
    ...openedImage(PATH),
    ...(known?.source === "tiff-meta" ? { calibration: known } : {}),
  };
  const saved = vi.fn<MosaicApi["saveProject"]>(() =>
    Promise.resolve({ ok: true, filePath: "/figs/a.mosaic", version: "v2" }),
  );
  const loadWorkingCopy = vi.fn<MosaicApi["loadWorkingCopy"]>(() =>
    Promise.resolve(copyWith(file)),
  );
  const disk = fakeDisk({ "/pics": ["a.png"] });
  await openInApp(figure, {
    ...disk.api,
    readPaths: (paths) =>
      Promise.resolve({
        folders: [],
        files: paths.map(() => file),
        refused: [],
      }),
    loadWorkingCopy,
    saveProject: saved,
    ...more,
  });
  await settled();
  return {
    disk,
    loadWorkingCopy,
    write: (more: Partial<OpenedImageDto>) => {
      file = { ...file, ...CHANGED, ...more };
    },
    /** What the project has as the scales of its images. */
    scales: async () => {
      fireEvent.click(screen.getByTestId("save-project"));
      await settled();
      const { state } = saved.mock.lastCall![0].file;
      return state.pool.map((item) => item.calibration);
    },
  };
}

const panel = (at: string) => screen.getByTestId(`panel-${at}`);
const messages = (kind: string) =>
  Array.from(
    document.querySelectorAll(`.toast--${kind} .toast-message`),
    (el) => el.textContent,
  );
const badges = () => screen.queryAllByRole("button", { name: "Check scale" });
const undoButton = () => screen.getByTestId<HTMLButtonElement>("undo-btn");
const activeTab = () => screen.getByRole("tab", { selected: true }).textContent;

async function removeFromPanel(at: string): Promise<void> {
  fireEvent.click(panel(at));
  fireEvent.click(screen.getByRole("button", { name: "Remove from panel" }));
  await settled();
}

async function placeFromTree(): Promise<void> {
  fireEvent.doubleClick(fileRow("a.png"), { detail: 2 });
  await settled();
}

const RESIZED =
  "a.png changed on disk since you added it. Its size in pixels is different, so check the crop and the scale you typed.";

describe("a file that is placed again after it changed", () => {
  it("marks the image that is there, and starts the new one without its scale", async () => {
    const { write, scales } = await start(figureOf(typed()));
    write({ width: 100, height: 50 });
    await dropFiles(panel("0-1"), [PATH], [597, 153]);
    expect(messages("warning")).toEqual([RESIZED]);
    expect(badges()).toHaveLength(1);
    expect(await scales()).toEqual([
      { ...scale(5), needsCheck: true },
      undefined,
    ]);
  });

  it("is one step to undo, which leaves the file as it is", async () => {
    const { write, scales } = await start(figureOf(typed()));
    write({ width: 100, height: 50 });
    await dropFiles(panel("0-1"), [PATH], [597, 153]);
    fireEvent.click(undoButton());
    expect(undoButton().disabled).toBe(true);
    expect(await scales()).toEqual([{ ...scale(5), needsCheck: true }]);
  });

  it("changes the image from Other images that is placed for it", async () => {
    const waiting = { ...typed(), calibration: scale(1, "tiff-meta") };
    const { write, scales, loadWorkingCopy } = await start({
      ...figureOf(),
      pool: [waiting],
    });
    write({ calibration: scale(2, "tiff-meta") });
    loadWorkingCopy.mockClear();
    await dropFiles(panel("0-0"), [PATH], [203, 153]);
    expect(await scales()).toEqual([scale(2, "tiff-meta")]);
    expect(loadWorkingCopy).toHaveBeenCalledTimes(1);
  });
});

describe("a typed scale whose image has left the project", () => {
  it("is there again when the file is placed again", async () => {
    const { disk, scales } = await start(figureOf(typed()));
    await disk.open("/pics");
    await removeFromPanel("0-0");
    expect(await scales()).toEqual([]);
    await placeFromTree();
    expect(await scales()).toEqual([scale(5)]);
  });

  it("is kept, and the app says for how long, when its folder is opened", async () => {
    const { disk, scales } = await start({ ...figureOf(), pool: [typed()] });
    expect(otherLines()).toEqual(["a.png×"]);
    await disk.open("/pics");
    expect(messages("warning")).toEqual([
      "a.png is now in the folder tree instead of Other images. Its typed scale is kept until you close this tab, and saved only while a panel shows the image.",
    ]);
    await placeFromTree();
    expect(await scales()).toEqual([scale(5)]);
  });

  it("is not named when a panel shows the image", async () => {
    const { disk } = await start(figureOf(typed()));
    await disk.open("/pics");
    expect(messages("warning")).toEqual([]);
  });
});

describe("a file that changed when its picture is loaded", () => {
  it("brings its scale along, with a message and no unsaved mark", async () => {
    const item = { ...typed(), calibration: scale(1, "tiff-meta") };
    const { write, scales, disk } = await start(figureOf(item));
    await disk.open("/pics");
    await scales();
    expect(activeTab()).toBe("a.mosaic");
    await removeFromPanel("0-0");
    write({ calibration: scale(2, "tiff-meta") });
    fireEvent.click(undoButton());
    await settled();
    expect(messages("warning")).toEqual([
      "a.png changed on disk since you added it. Its scale changed with it.",
    ]);
    expect(undoButton().disabled).toBe(true);
    expect(activeTab()).toBe("a.mosaic");
    expect(await scales()).toEqual([scale(2, "tiff-meta")]);
  });
});

describe("an image that is located again", () => {
  it("is marked when the file found has another size", async () => {
    const item = typed();
    const project: LoadedProject = {
      ...projectOf(figureOf(item)),
      images: [],
      missing: [{ imageId: "1", filename: "a.png", attemptedPaths: [PATH] }],
    };
    const found = {
      ...openedImage("/new/a.png"),
      ...CHANGED,
      width: 100,
      height: 50,
    };
    await openInApp(figureOf(item), {
      loadProject: () => Promise.resolve(project),
      openImages: () =>
        Promise.resolve({ canceled: false, files: [found], refused: [] }),
      loadWorkingCopy: (path) =>
        Promise.resolve(
          path === PATH
            ? { ok: false, reason: "missing", message: "gone" }
            : copyWith(found),
        ),
    });
    fireEvent.click(screen.getByTestId("relink-locate-1"));
    await settled();
    expect(messages("warning")).toEqual([
      "a.png isn't the same as before. Its size in pixels is different, so check the crop and the scale you typed.",
    ]);
    expect(badges()).toHaveLength(1);
  });
});

describe("an image located at a wrong file first", () => {
  it("has its scale unmarked once the right one is picked, without Done", async () => {
    const item = typed();
    const right = openedImage("/new/a.png");
    const wrong = { ...openedImage("/new/b.png"), width: 100, height: 50 };
    const picks = [wrong, right];
    const disk = new Map([wrong, right].map((f) => [f.filePath, f]));
    const { scales } = await start(figureOf(item), {
      loadProject: () =>
        Promise.resolve({
          ...projectOf(figureOf(item)),
          images: [],
          missing: [
            { imageId: "1", filename: "a.png", attemptedPaths: [PATH] },
          ],
        }),
      openImages: () =>
        Promise.resolve({
          canceled: false,
          files: [picks.shift()!],
          refused: [],
        }),
      loadWorkingCopy: (path) => {
        const file = disk.get(path);
        return Promise.resolve(
          file === undefined
            ? { ok: false, reason: "missing", message: "gone" }
            : copyWith(file),
        );
      },
    });
    fireEvent.click(screen.getByTestId("relink-locate-1"));
    await settled();
    expect(badges()).toHaveLength(1);
    // Closing the tab asks now, instead of dropping what was located.
    expect(undoButton().disabled).toBe(false);
    fireEvent.click(screen.getByTestId("relink-locate-1"));
    await settled();
    expect(badges()).toHaveLength(0);
    fireEvent.pointerDown(screen.getByTestId("relink-backdrop"));
    expect(screen.queryByTestId("relink-modal")).toBeNull();
    expect(await scales()).toEqual([scale(5)]);
  });
});

describe("the small picture in Other images", () => {
  it("is read again when the project learns that the file changed", async () => {
    const loadPreview = vi.fn<MosaicApi["loadPreview"]>(() =>
      Promise.resolve({
        ok: true,
        preview: { width: 200, height: 100, webp: new Uint8Array(1) },
      }),
    );
    const { write } = await start(figureOf(typed()), { loadPreview });
    expect(otherLines()).toEqual(["a.png✓"]);
    loadPreview.mockClear();
    write({});
    await dropFiles(panel("0-0"), [PATH], [203, 153]);
    expect(loadPreview).toHaveBeenCalledTimes(1);
  });
});

describe("the mark on a panel", () => {
  it("goes from every panel of the file with one click in its window", async () => {
    const marked = {
      ...typed(),
      calibration: { ...scale(5), needsCheck: true },
    };
    const { scales } = await start(
      figureOf(
        marked as ImagePoolItem,
        { ...marked, id: "2" } as ImagePoolItem,
      ),
    );
    expect(badges()).toHaveLength(2);
    fireEvent.click(badges()[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Scale is right" }));
    expect(badges()).toEqual([]);
    expect(await scales()).toEqual([scale(5), scale(5)]);
  });
});

describe("a picture that couldn't be read", () => {
  it("comes back when the user comes back to the app", async () => {
    const { loadWorkingCopy } = await start(figureOf());
    loadWorkingCopy.mockResolvedValueOnce({
      ok: false,
      reason: "missing",
      message: "gone",
    });
    await dropFiles(panel("0-0"), [PATH], [203, 153]);
    fireEvent.click(panel("0-0"));
    const crop = () => {
      fireEvent.click(screen.getByRole("button", { name: "Crop…" }));
      return screen.queryByTestId("crop-modal");
    };
    expect(crop()).toBeNull();
    fireEvent.focus(window);
    await settled();
    expect(crop()).not.toBeNull();
    expect(filePanel().queryByText(/Loading/)).toBeNull();
  });
});

describe("a picture that goes while a window shows it", () => {
  it.each(["Crop…", "Calibrate scale…"])(
    "closes the window of %s for good",
    async (button) => {
      let read = (_: ReadPathsResult): void => {};
      const { loadWorkingCopy } = await start(figureOf(typed()), {
        readPaths: () => new Promise((done) => (read = done)),
      });
      fireEvent.click(panel("0-0"));
      await dropFiles(panel("0-1"), [PATH], [597, 153]);
      fireEvent.click(screen.getByRole("button", { name: button }));
      expect(screen.queryByRole("dialog")).not.toBeNull();

      loadWorkingCopy.mockResolvedValueOnce({
        ok: false,
        reason: "unreadable",
        message: "why",
      });
      const file = { ...openedImage(PATH), ...CHANGED };
      read({ folders: [], files: [file], refused: [] });
      await settled();
      expect(screen.queryByRole("dialog")).toBeNull();

      fireEvent.focus(window);
      await settled();
      expect(screen.queryByRole("dialog")).toBeNull();
      // Its picture is back, so the button works again.
      fireEvent.click(panel("0-0"));
      fireEvent.click(screen.getByRole("button", { name: button }));
      expect(screen.queryByRole("dialog")).not.toBeNull();
    },
  );
});

describe("a file and a link to it", () => {
  const entry = (name: string): FolderEntry => ({
    kind: "image",
    name,
    path: `/pics/${name}`,
    mime: "image/png",
    stamp: { bytes: 1, mtimeMs: 1 },
    ...(name === "link.png" ? { realPath: PATH } : {}),
  });
  const read = (path: string): OpenedImageDto => ({
    ...openedImage(path),
    ...(path === PATH ? {} : { realPath: PATH }),
  });
  const startWithLink = async (figure: FigureState) => {
    const started = await start(figure, {
      listFolder: () =>
        Promise.resolve({
          ok: true,
          entries: ["a.png", "link.png"].map(entry),
        }),
      readPaths: (paths) =>
        Promise.resolve({ folders: [], files: paths.map(read), refused: [] }),
      loadWorkingCopy: (path) => Promise.resolve(copyWith(read(path))),
    });
    await started.disk.open("/pics");
    return started;
  };

  it("have one tick and one scale", async () => {
    const { scales } = await startWithLink(figureOf(typed()));
    expect(treeLines()).toEqual(["pics", "a.png✓", "link.png✓"]);
    fireEvent.doubleClick(fileRow("link.png"), { detail: 2 });
    await settled();
    expect(treeLines()).toEqual(["pics", "a.png✓ 2", "link.png✓ 2"]);
    expect(await scales()).toEqual([scale(5), scale(5)]);
  });

  it("have one menu", async () => {
    await startWithLink(figureOf(typed()));
    fireEvent.contextMenu(fileRow("link.png"));
    const remove = screen.getByRole("menuitem", { name: "Remove from figure" });
    expect(remove.getAttribute("aria-disabled")).not.toBe("true");
    fireEvent.click(remove);
    expect(treeLines()).toEqual(["pics", "a.png", "link.png"]);
  });
});
