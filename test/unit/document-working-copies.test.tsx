// @vitest-environment jsdom
import { StrictMode } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react";
import { App } from "../../src/renderer/App";
import { useWorkingCopies } from "../../src/renderer/hooks/useWorkingCopies";
import { initialFigureState } from "../../src/renderer/model/figure-state";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import { toMosaicFile } from "../../src/renderer/model/serialize";
import type {
  ExportRequest,
  ImageHeader,
  LoadProjectResult,
  MissingImageDto,
  MosaicApi,
  OpenedImageDto,
  OpenImagesResult,
  ResolvedImageDto,
  StartExportResult,
  WorkingCopyResult,
} from "../../src/preload/api";
import { basename } from "../../src/renderer/basename";
import { dropFiles, filePanel, stubBrowser } from "../helpers/app";

class FakeBitmap {
  closed = false;
  constructor(
    readonly width: number,
    readonly height: number,
  ) {}
  close(): void {
    this.closed = true;
  }
}

/** Every bitmap made in the test. */
let made: FakeBitmap[];
let requests: {
  filePath: string;
  mime: string;
  answer: (result: WorkingCopyResult) => void;
}[];
let drawn: { canvas: HTMLCanvasElement; what: unknown }[];
let frames: FrameRequestCallback[];
let openImages: () => Promise<OpenImagesResult>;
let project: LoadProjectResult;
let startExport: ReturnType<typeof vi.fn<MosaicApi["startExport"]>>;
let menuListener: ((ev: string) => void) | undefined;

// Draws nothing, but like a real context it refuses a closed bitmap.
function fakeContext(canvas: HTMLCanvasElement): RenderingContext {
  const own: Record<string, unknown> = {
    drawImage: (bitmap: FakeBitmap) => {
      if (bitmap.closed) throw new Error("drew a closed ImageBitmap");
      drawn.push({ canvas, what: bitmap });
    },
    fillText: (text: string) => drawn.push({ canvas, what: text }),
    measureText: () => ({ width: 10 }),
  };
  return new Proxy(own, {
    get: (target, key: string) => target[key] ?? (() => {}),
  }) as unknown as RenderingContext;
}

stubBrowser();

beforeEach(() => {
  made = [];
  requests = [];
  drawn = [];
  frames = [];
  startExport = vi.fn<MosaicApi["startExport"]>();
  const api: Partial<MosaicApi> = {
    onMenuEvent: (cb) => {
      menuListener = cb as (ev: string) => void;
      return () => {};
    },
    onAppEvent: () => () => {},
    onSelectTab: () => () => {},
    watchFolders: () => {},
    onFolderChanged: () => () => {},
    syncRecentFolders: () => Promise.resolve([]),
    onOpenRecentFolder: () => () => {},
    syncTabs: vi.fn(),
    setTheme: vi.fn(),
    confirmDiscard: () => Promise.resolve("discard"),
    openImages: () => openImages(),
    pathOfFile: (file) => file.name,
    readPaths: (paths) =>
      Promise.resolve({
        folders: [],
        files: paths.map((path) => picked(basename(path))),
        refused: [],
      }),
    loadProject: () => Promise.resolve(project),
    startExport: (request) => startExport(request),
    onExportProgress: () => () => {},
    // The rows' small previews have nothing to do with the pictures here.
    loadPreview: () => new Promise(() => {}),
    loadWorkingCopy: (filePath, mime) =>
      new Promise((answer) => requests.push({ filePath, mime, answer })),
  };
  vi.stubGlobal("api", api);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal("PointerEvent", MouseEvent);
  vi.stubGlobal("ImageData", class {});
  vi.stubGlobal("createImageBitmap", () => {
    const bitmap = new FakeBitmap(20, 10);
    made.push(bitmap);
    return Promise.resolve(bitmap);
  });
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) =>
    frames.push(cb),
  );
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    function (this: HTMLCanvasElement) {
      return fakeContext(this);
    },
  );
});

/** One turn of the event loop runs everything a settled promise sets off. */
const settled = () =>
  act(() => new Promise<void>((done) => setImmediate(done)));

const HEADER: ImageHeader = {
  width: 200,
  height: 100,
  bitDepth: 8,
  pages: 1,
  stamp: { bytes: 1, mtimeMs: 1 },
};

const COPY: Extract<WorkingCopyResult, { ok: true }> = {
  ok: true,
  copy: {
    width: 20,
    height: 10,
    rgba: new Uint8Array(800),
    header: HEADER,
  },
};

/** Answers a load and returns the bitmap made from it, if any. */
async function answer(index: number, result: WorkingCopyResult = COPY) {
  const before = made.length;
  requests[index]!.answer(result);
  await settled();
  return made[before];
}

function picked(name: string): OpenedImageDto {
  return {
    filePath: `/pics/${name}`,
    mime: "image/png",
    ...HEADER,
  };
}

/** What the open dialog answers from now on. */
function willPick(files: OpenedImageDto[], refused: string[] = []): void {
  openImages = () => Promise.resolve({ canceled: false, files, refused });
}

/**
 * Opens a project saved as `/old/fig.mosaic`, through the menu. The first
 * panels show the images.
 */
async function openProject(
  pool: ImagePoolItem[],
  images: ResolvedImageDto[],
  missing: MissingImageDto[] = [],
): Promise<void> {
  const filePath = "/old/fig.mosaic";
  const blank = initialFigureState();
  const panels = blank.panels.map((panel, i) => {
    const imageId = pool[i]?.id;
    return imageId === undefined
      ? panel
      : { ...panel, imageId, transform: DEFAULT_TRANSFORM };
  });
  project = {
    ok: true,
    filePath,
    version: "v1",
    file: toMosaicFile({
      state: { ...blank, pool, panels },
      canvas: { widthPx: 100, heightPx: 100, background: "#FFFFFF" },
      appVersion: "0.0.0",
    }),
    images,
    missing,
    folders: [],
  };
  act(() => menuListener?.("menu:open"));
  await settled();
}

async function addImages(...names: string[]): Promise<void> {
  willPick(names.map(picked));
  fireEvent.click(screen.getByTestId("add-images"));
  await settled();
}

/** Adds an image straight into the first panel, which selects it. */
async function addToPanel(name: string): Promise<void> {
  willPick([picked(name)]);
  fireEvent.click(screen.getByTestId("browse-zone-0-0"));
  await settled();
}

const undo = () => fireEvent.click(screen.getByTestId("undo-btn"));
const redo = () => fireEvent.click(screen.getByTestId("redo-btn"));
const press = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));

/** Runs the waiting frames; returns what the last one put on the figure. */
function painted(): unknown[] {
  drawn = [];
  act(() => frames.splice(0).forEach((frame) => frame(0)));
  const figures: HTMLElement[] = screen.getAllByTestId("editor-canvas");
  return drawn.filter((d) => figures.includes(d.canvas)).map((d) => d.what);
}

function drawApp(): void {
  render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

describe("pictures follow the pool", () => {
  it("brings a removed image back with its picture on Undo (B18)", async () => {
    drawApp();
    await addImages("cells.png");
    const first = await answer(0);
    expect(first?.closed).toBe(false);

    press("Remove cells.png from project");
    expect(filePanel().queryByText("cells.png")).toBeNull();
    expect(first?.closed).toBe(true);

    undo();
    expect(filePanel().getByText("cells.png")).toBeDefined();
    expect(requests.map((r) => [r.filePath, r.mime])).toEqual([
      ["/pics/cells.png", "image/png"],
      ["/pics/cells.png", "image/png"],
    ]);
    const second = await answer(1);
    expect(second?.closed).toBe(false);
  });

  it("shows on the panel what its picture is doing, then the picture (B4)", async () => {
    drawApp();
    await addToPanel("cells.png");
    expect(painted()).toContain("Loading…");

    const first = await answer(0);
    expect(painted()).toContain(first);

    undo();
    expect(first?.closed).toBe(true);
    redo();
    expect(painted()).toContain("Loading…");
    const second = await answer(1);
    // The frame that will draw the second picture still waits when Undo
    // closes it. `drawImage` would throw.
    expect(frames.length).toBeGreaterThan(0);
    undo();
    expect(second?.closed).toBe(true);
    expect(painted()).not.toContain(second);
  });

  it("marks an unreadable image on its panel, and loads the rest (B19)", async () => {
    drawApp();
    await addToPanel("broken.png");
    await addImages("good.png");
    expect(filePanel().getByText("Loading 1 of 2…")).toBeDefined();

    await answer(0, { ok: false, reason: "unreadable", message: "damaged" });
    expect(filePanel().getByText("Loading 2 of 2…")).toBeDefined();
    expect(painted()).toContain("Can't read this image");

    const good = await answer(1);
    expect(good?.closed).toBe(false);
  });

  it("says why images can't be read in one toast, and only once", async () => {
    drawApp();
    await addToPanel("cut.png");
    await addImages("locked.png");
    await answer(0, { ok: false, reason: "unreadable", message: "it is cut" });
    expect(screen.queryByText(/can't be shown/)).toBeNull();
    const locked = "you don't have permission to read it";
    await answer(1, { ok: false, reason: "unreadable", message: locked });
    const said = () => screen.queryAllByText(/can't be shown/);
    expect(said().map((toast) => toast.textContent)).toEqual([
      "cut.png can't be shown: it is cut.\n" +
        `locked.png can't be shown: ${locked}.`,
    ]);

    // Coming back to the window tries both again.
    fireEvent.focus(window);
    await answer(2, { ok: false, reason: "unreadable", message: "it is cut" });
    await answer(3, { ok: false, reason: "unreadable", message: locked });
    expect(said()).toHaveLength(1);
  });

  it("closes every bitmap of a closed tab", async () => {
    drawApp();
    await addToPanel("a.png");
    await addImages("b.png");
    await answer(0);
    await answer(1);
    expect(made.some((bitmap) => !bitmap.closed)).toBe(true);

    act(() => menuListener?.("menu:close-tab"));
    await settled();
    expect(screen.queryByText("a.png")).toBeNull();
    expect(made.filter((bitmap) => !bitmap.closed)).toEqual([]);
  });

  it("keeps its pictures through StrictMode's second mount", async () => {
    const pool: ImagePoolItem[] = [
      {
        id: "a",
        filename: "a.png",
        filePath: "/pics/a.png",
        mime: "image/png",
        width: 20,
        height: 10,
        bitDepth: 8,
      },
    ];
    const { result } = renderHook(() => useWorkingCopies(pool), {
      wrapper: StrictMode,
    });
    const bitmap = await answer(0);
    expect(result.current.bitmaps.get("a")).toBe(bitmap);
    expect(bitmap?.closed).toBe(false);
  });
});

describe("adding a batch", () => {
  it("adds the good files as one undo step and names the others (B3, B5, B-keep2)", async () => {
    drawApp();
    willPick(
      [picked("a.png"), { ...picked("stack.png"), pages: 20 }],
      ["First refusal.", "Second refusal."],
    );
    fireEvent.click(screen.getByTestId("add-images"));
    await settled();

    expect(
      filePanel()
        .getAllByText(/\.png$/)
        .map((el) => el.textContent),
    ).toEqual(["a.png", "stack.png"]);
    const toasts = Array.from(document.querySelectorAll(".toast"));
    expect(toasts.map((t) => [t.className, t.textContent])).toEqual([
      ["toast toast--error", "!First refusal.\nSecond refusal.×"],
      [
        "toast toast--info",
        "istack.png has 20 pages. Only the first one is used.×",
      ],
    ]);

    undo();
    expect(filePanel().queryByText(/\.png$/)).toBeNull();
  });

  it.each<[string, () => Promise<OpenImagesResult>]>([
    [
      "every file is refused",
      () => Promise.resolve({ canceled: false, files: [], refused: ["Why."] }),
    ],
    ["the call fails", () => Promise.reject(new Error("Why."))],
  ])("changes nothing and says why when %s", async (_, answer) => {
    drawApp();
    openImages = answer;
    fireEvent.click(screen.getByTestId("browse-zone-0-0"));
    await settled();
    expect(screen.getByText("Why.").closest(".toast--error")).not.toBeNull();
    expect(screen.getByTestId<HTMLButtonElement>("undo-btn").disabled).toBe(
      true,
    );
    expect(screen.queryByTestId("selected-panel-handles")).toBeNull();
  });
});

describe("opening a project", () => {
  function savedImage(name: string): ImagePoolItem {
    const { pages: _pages, ...item } = picked(name);
    return { ...item, id: name, filename: name, filePath: `/old/${name}` };
  }

  /** The same image, found in another folder. */
  function foundImage(name: string, width = 200): ResolvedImageDto {
    const { filePath, mime, ...header } = { ...picked(name), width };
    return { imageId: name, filePath, mime, header };
  }

  const toasts = () =>
    Array.from(document.querySelectorAll(".toast")).map((toast) => [
      toast.className,
      toast.textContent,
    ]);

  it.each(["the untouched tab", "a new tab"])(
    "into %s shows what was found, with nothing to undo or save",
    async (where) => {
      drawApp();
      const activeTab = () =>
        screen.getByRole("tab", { selected: true }).textContent;
      const canUndo = () =>
        !screen.getByTestId<HTMLButtonElement>("undo-btn").disabled;
      if (where === "a new tab") {
        fireEvent.change(screen.getAllByRole("spinbutton")[0]!, {
          target: { value: "3" },
        });
        expect([activeTab(), canUndo()]).toEqual(["Untitled•", true]);
      }

      await openProject([savedImage("cells.png")], [foundImage("cells.png")]);
      expect([activeTab(), canUndo()]).toEqual(["fig.mosaic", false]);
      expect(requests.map((r) => r.filePath)).toEqual(["/pics/cells.png"]);
      const bitmap = await answer(0);
      expect(painted()).toContain(bitmap);

      // The mark that makes a load clean must not outlive it.
      fireEvent.click(screen.getAllByTestId("panel-0-0").at(-1)!);
      press("Remove from panel");
      expect([activeTab(), canUndo()]).toEqual(["fig.mosaic•", true]);
    },
  );

  it("names the images whose size changed in one toast (B17)", async () => {
    const changed = ["a.png", "b.png", "c.png", "d.png"];
    const { header: _header, ...unread } = foundImage("bad.png", 300);
    drawApp();
    await openProject([...changed, "same.png", "bad.png"].map(savedImage), [
      ...changed.map((name) => foundImage(name, 300)),
      foundImage("same.png"),
      unread,
    ]);
    const sentences = ["a.png", "b.png", "c.png"].map(
      (name) =>
        `${name} changed on disk since you added it. Its size in pixels is different, so check the crop.`,
    );
    expect(toasts()).toEqual([
      ["toast toast--warning", `!${sentences.join("\n")}\n+1 more×`],
      ["toast toast--success", "✓Loaded fig.mosaic×"],
    ]);
  });
});

describe("relinking", () => {
  it.each([
    ["the same path", "/pics/cells.png"],
    ["another path", "/old/cells.png"],
  ])(
    "to %s loads the picture once, from the file picked (B-keep6)",
    async (_, savedPath) => {
      const saved: ImagePoolItem = {
        ...picked("cells.png"),
        id: "a",
        filename: "cells.png",
        filePath: savedPath,
      };
      drawApp();
      await openProject(
        [saved],
        [],
        [{ imageId: "a", filename: "cells.png", attemptedPaths: [savedPath] }],
      );
      await answer(0, { ok: false, reason: "missing", message: "gone" });

      willPick([picked("cells.png")]);
      fireEvent.click(screen.getByTestId("relink-locate-a"));
      await settled();
      fireEvent.click(screen.getByTestId("relink-done"));
      const bitmap = await answer(1);

      expect(requests.map((r) => r.filePath)).toEqual([
        savedPath,
        "/pics/cells.png",
      ]);
      expect(painted()).toContain(bitmap);
    },
  );
});

describe("Calibrate and Crop without a picture", () => {
  const windows = () => [
    screen.queryByTestId("calibration-modal"),
    screen.queryByTestId("crop-modal"),
  ];

  it.each(["Calibrate scale…", "Crop…"])(
    "%s says the image is still loading, and opens nothing later",
    async (button) => {
      drawApp();
      await addToPanel("cells.png");
      press(button);
      const toast = screen.getByText("cells.png is still loading.");
      expect(toast.closest(".toast--info")).not.toBeNull();
      expect(windows()).toEqual([null, null]);

      await answer(0);
      expect(windows()).toEqual([null, null]);
      press(button);
      expect(windows().filter((w) => w !== null)).toHaveLength(1);
    },
  );

  it.each([
    ["Calibrate scale…", "unreadable"],
    ["Calibrate scale…", "missing"],
    ["Crop…", "unreadable"],
    ["Crop…", "missing"],
  ] as const)(
    "%s says it can't read an image that is %s",
    async (button, reason) => {
      drawApp();
      await addToPanel("cells.png");
      await answer(0, { ok: false, reason, message: "why" });
      press(button);
      const toast = screen.getByText("Can't read cells.png.");
      expect(toast.closest(".toast--error")).not.toBeNull();
      expect(windows()).toEqual([null, null]);
    },
  );

  it("the crop badge answers like the Crop button", async () => {
    drawApp();
    await addToPanel("cells.png");
    await answer(0);
    press("Crop…");
    fireEvent.change(screen.getByTestId("crop-aspect"), {
      target: { value: "4:3" },
    });
    fireEvent.click(screen.getByTestId("crop-apply"));
    undo();
    undo();
    redo();
    redo();

    fireEvent.click(screen.getByTestId("crop-badge-0-0"));
    expect(screen.getByText("cells.png is still loading.")).toBeDefined();
    await answer(1);
    expect(windows()).toEqual([null, null]);
  });

  it("the scale bar tool leaves nothing pending", async () => {
    drawApp();
    await addToPanel("cells.png");
    fireEvent.click(screen.getByTestId("anno-tool-scalebar"));
    fireEvent.pointerDown(screen.getByTestId("annotation-layer"), {
      button: 0,
      clientX: 50,
      clientY: 50,
    });
    expect(screen.getByText("cells.png is still loading.")).toBeDefined();
    await answer(0);
    expect(windows()).toEqual([null, null]);

    // Calibrating by the button must not place the bar asked for before.
    fireEvent.click(screen.getByTestId("anno-tool-select"));
    press("Calibrate scale…");
    const canvas = screen.getByTestId("calibration-canvas");
    fireEvent.click(canvas, { clientX: 1, clientY: 1 });
    fireEvent.click(canvas, { clientX: 15, clientY: 1 });
    painted();
    fireEvent.click(screen.getByTestId("calibration-save"));
    expect(screen.queryByTestId("calibration-modal")).toBeNull();
    const texts = painted().filter((what) => typeof what === "string");
    expect(texts.filter((text) => text.includes("µm"))).toEqual([]);
  });

  it.each(["Calibrate scale…", "Crop…"])(
    "an open %s window keeps its image, whatever Undo is asked for",
    async (button) => {
      drawApp();
      await addToPanel("cells.png");
      await answer(0);
      press(button);
      expect(windows().filter((w) => w !== null)).toHaveLength(1);

      undo();
      expect(windows().filter((w) => w !== null)).toHaveLength(1);
    },
  );
});

describe("Frame mode without a picture", () => {
  it.each([
    [
      "a double-click",
      () => fireEvent.doubleClick(screen.getByTestId("panel-0-0")),
    ],
    ["Enter", () => fireEvent.keyDown(document.body, { key: "Enter" })],
  ])(
    "%s only selects the panel until the picture is there",
    async (_, enter) => {
      drawApp();
      await addToPanel("cells.png");
      const now = () => [
        screen.getByTestId("panel-0-0").getAttribute("data-mode"),
        screen.queryByTestId("frame-chrome") !== null,
      ];
      enter();
      expect(now()).toEqual(["selected", false]);
      await answer(0);
      expect(now()).toEqual(["selected", false]);
      enter();
      expect(now()).toEqual(["editing", true]);
    },
  );
});

describe("Frame mode when the picture goes", () => {
  /** Frames a picture, and drops another file on it that is still loading. */
  async function replaceFramed(): Promise<void> {
    drawApp();
    await addToPanel("cells.png");
    await answer(0);
    fireEvent.doubleClick(screen.getByTestId("panel-0-0"));
    expect(mode()).toBe("editing");
    await dropFiles(screen.getByTestId("panel-0-0"), ["/pics/b.tif"], [50, 50]);
    expect(requests.map((r) => r.filePath)).toEqual([
      "/pics/cells.png",
      "/pics/b.tif",
    ]);
  }
  const mode = () => screen.getByTestId("panel-0-0").dataset.mode;
  const hint = () => screen.getByTestId("hint-bar").textContent;

  it("shows the panel as selected until the new one is there", async () => {
    await replaceFramed();
    expect(mode()).toBe("selected");
    expect(hint()).not.toContain("frame");
    await answer(1);
    expect(mode()).toBe("editing");
  });

  it("ends when it can't be read", async () => {
    await replaceFramed();
    await answer(1, { ok: false, reason: "unreadable", message: "why" });
    expect(mode()).toBe("selected");
    expect(hint()).not.toContain("frame");
    expect(screen.queryByText(/pan & zoom/)).toBeNull();
    expect(screen.getByTestId("panel-0-0").draggable).toBe(true);
  });

  it("isn't offered for a stretched picture", async () => {
    drawApp();
    await addToPanel("cells.png");
    await answer(0);
    expect(hint()).toContain("Double-click to frame");
    expect(screen.getByText(/double-click panel to pan & zoom/)).toBeDefined();
    fireEvent.change(screen.getByLabelText("Fit"), {
      target: { value: "stretch" },
    });
    expect(hint()).toContain("Stretch can't be framed, Fit and Fill can");
    expect(screen.queryByText(/double-click panel/)).toBeNull();
  });
});

async function exportPng(): Promise<void> {
  act(() => menuListener?.("menu:export-png"));
  await settled();
}

it("exports the same at every zoom (B-keep8)", async () => {
  startExport.mockResolvedValue({ ok: false, reason: "canceled" });
  drawApp();
  await addToPanel("cells.png");
  await answer(0);
  await exportPng();
  const percent = () =>
    screen.getByTestId<HTMLInputElement>("zoom-pct-input").value;
  const before = percent();
  act(() => menuListener?.("menu:zoom-in"));
  expect(percent()).not.toBe(before);
  await exportPng();
  const [[first], [second]] = startExport.mock.calls as [
    [ExportRequest],
    [ExportRequest],
  ];
  expect(second).toEqual({ ...first, exportId: second.exportId });
});

describe("an export that main stops for its originals", () => {
  const imageId = () => startExport.mock.calls[0]![0].originals[0]!.imageId;

  function willFind(
    find: (
      id: string,
    ) => Omit<
      Extract<StartExportResult, { reason: "originals" }>,
      "ok" | "reason"
    >,
  ): void {
    startExport.mockImplementation(({ originals }) =>
      Promise.resolve({
        ok: false,
        reason: "originals",
        ...find(originals[0]!.imageId),
      }),
    );
  }

  it("opens the relink window for a missing file (B12)", async () => {
    willFind((id) => ({ missing: [id], changed: [] }));
    drawApp();
    await addToPanel("cells.png");
    await answer(0);
    await exportPng();
    expect(
      within(screen.getByTestId("relink-modal")).getByTestId(
        `relink-locate-${imageId()}`,
      ),
    ).toBeDefined();
  });

  it("loads a changed file again and takes over its size (B13)", async () => {
    const now: ImageHeader = {
      ...HEADER,
      width: 300,
      height: 120,
      stamp: { bytes: 2, mtimeMs: 2 },
    };
    willFind((id) => ({
      missing: [],
      changed: [{ imageId: id, header: now }],
    }));
    drawApp();
    await addToPanel("cells.png");
    await answer(0);
    await exportPng();
    expect(requests.map((r) => r.filePath)).toEqual([
      "/pics/cells.png",
      "/pics/cells.png",
    ]);

    // Until the new picture is there, nobody has seen it.
    await exportPng();
    expect(startExport).toHaveBeenCalledTimes(1);
    expect(screen.getByText("cells.png is still loading.")).toBeDefined();

    await answer(1, { ok: true, copy: { ...COPY.copy, header: now } });
    await exportPng();
    expect(startExport.mock.calls[1]![0].originals[0]).toMatchObject({
      width: 300,
      height: 120,
    });
  });
});
