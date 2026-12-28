// @vitest-environment jsdom
/** Marking panels, merging them, and the pictures in them, in the real `App`. */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { MosaicApi } from "../../src/preload/api";
import { App } from "../../src/renderer/App";
import { DRAG_MIME, serializeDrag } from "../../src/renderer/dnd/drag-payload";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import {
  openedImage,
  openInApp,
  projectOf,
  sendDrag,
  settled,
  stubApi,
  stubBrowser,
} from "../helpers/app";
import { image } from "../helpers/figures";
import { chooseForPanel } from "../helpers/menus";

stubBrowser();

/** 2 × 2 with these images, row by row. */
function figure(...images: (string | null)[]): FigureState {
  const blank = initialFigureState();
  return {
    ...blank,
    pool: images.filter((id) => id !== null).map(image),
    panels: blank.panels.map((p, i) => {
      const imageId = images[i];
      return imageId == null
        ? p
        : { ...p, imageId, transform: DEFAULT_TRANSFORM };
    }),
  };
}

const cell = (at: string) => screen.getByTestId(`panel-${at}`);
const press = (at: string, shiftKey = false) =>
  fireEvent.click(screen.queryByTestId(`browse-zone-${at}`) ?? cell(at), {
    shiftKey,
  });
const mergeButton = () => screen.getByTestId<HTMLButtonElement>("merge-button");
const messages = (): (string | null)[] =>
  Array.from(
    document.querySelectorAll(".toast:not(.toast--success) > span + span"),
    (text) => text.textContent,
  );

describe("marking panels for a merge", () => {
  it("a click and a Shift-click mark both panels", async () => {
    await openInApp(figure("a", "b"));
    press("0-0");
    press("0-1", true);
    expect(mergeButton().textContent).toBe("Merge (2)");
    expect(mergeButton().disabled).toBe(false);
    press("0-0", true);
    expect(mergeButton().textContent).toBe("Merge");
  });

  it("a Shift-click on the selected panel marks only that one", async () => {
    await openInApp(figure("a", "b"));
    press("0-0");
    press("0-0", true);
    expect(screen.getByTestId("merge-hint")).toBeTruthy();
    press("0-1", true);
    expect(mergeButton().textContent).toBe("Merge (2)");
  });

  it("a mark goes with its row", async () => {
    await openInApp(figure("a", "b", "c", "d"));
    press("1-0", true);
    const rows = screen.getByLabelText("Rows");
    fireEvent.change(rows, { target: { value: "1" } });
    fireEvent.keyDown(rows, { key: "Enter" });
    expect(screen.queryByTestId("panel-1-0")).toBeNull();
    press("0-0", true);
    press("0-1", true);
    expect(mergeButton().textContent).toBe("Merge (2)");
    expect(mergeButton().disabled).toBe(false);
  });

  it("a mark goes when its panel is hidden", async () => {
    await openInApp(figure());
    fireEvent.click(cell("0-0"));
    press("0-1", true);
    chooseForPanel(cell("0-0"), "Hide panel");
    expect(mergeButton().textContent).toBe("Merge");
    fireEvent.keyDown(window, { key: "m" });
    expect(cell("0-0").dataset.hidden).toBe("true");
    expect(cell("0-1")).toBeTruthy();
  });

  it("a project that is opened has none", async () => {
    const chooseInMenu = stubApi({
      loadProject: () => Promise.resolve(projectOf(figure("a", "b"))),
    });
    render(<App />);
    press("0-0", true);
    press("0-1", true);
    expect(mergeButton().textContent).toBe("Merge (2)");
    await chooseInMenu("menu:open");
    expect(mergeButton().textContent).toBe("Merge");
  });
});

describe("a merge", () => {
  const merge = () => fireEvent.keyDown(window, { key: "m" });

  it("keeps the only picture, without a word", async () => {
    await openInApp(figure(null, "b"));
    press("0-0", true);
    press("0-1", true);
    merge();
    expect(cell("0-0").style.width).toBe("776px");
    expect(cell("0-0").dataset.interactive).toBe("panel");
    expect(messages()).toEqual([]);
  });

  it("says which picture it keeps and how many it takes out", async () => {
    await openInApp(figure(null, "b", "c", "d"));
    for (const at of ["0-0", "0-1", "1-0", "1-1"]) press(at, true);
    merge();
    expect(messages()).toEqual([
      "The merged panel keeps b.png. 2 other images were taken out of the figure.",
    ]);
  });
});

describe("the middle of an empty panel", () => {
  const openImages = vi.fn<MosaicApi["openImages"]>();

  it("asks for images once in a double-click", async () => {
    openImages.mockReset();
    openImages.mockResolvedValue({ canceled: true });
    await openInApp(figure(), { openImages });
    const zone = screen.getByTestId("browse-zone-1-1");
    fireEvent.click(zone, { detail: 1 });
    fireEvent.click(zone, { detail: 2 });
    expect(openImages).toHaveBeenCalledOnce();
  });

  it("asks for nothing in the second click on a gap's +", async () => {
    openImages.mockReset();
    const state = figure();
    await openInApp(
      { ...state, panels: state.panels.slice(0, 3) },
      { openImages },
    );
    fireEvent.click(screen.getByTestId("hole-1-1"), { detail: 1 });
    fireEvent.click(screen.getByTestId("browse-zone-1-1"), { detail: 2 });
    expect(openImages).not.toHaveBeenCalled();
  });

  it("asks again only when the first answer is there", async () => {
    let answer: (
      r: Awaited<ReturnType<MosaicApi["openImages"]>>,
    ) => void = () => {};
    openImages.mockReset();
    openImages.mockImplementation(() => new Promise((done) => (answer = done)));
    await openInApp(figure(), { openImages });
    press("1-1");
    press("0-1");
    expect(openImages).toHaveBeenCalledOnce();
    answer({
      canceled: false,
      files: [openedImage("/x/a.png")],
      refused: [],
    });
    await settled();
    expect(cell("1-1").dataset.interactive).toBe("panel");
    press("0-1");
    expect(openImages).toHaveBeenCalledTimes(2);
  });

  it("moves the view in a drag, and asks for nothing", async () => {
    openImages.mockReset();
    await openInApp(figure(), { openImages });
    const zone = screen.getByTestId("browse-zone-1-1");
    fireEvent.pointerDown(zone, { button: 0, clientX: 500, clientY: 400 });
    expect(document.querySelector(".canvas-pane.is-panning")).not.toBeNull();
    fireEvent.pointerMove(zone, { clientX: 440, clientY: 400 });
    fireEvent.pointerUp(zone, { button: 0, clientX: 440, clientY: 400 });
    fireEvent.click(zone, { detail: 1, clientX: 440, clientY: 400 });
    expect(openImages).not.toHaveBeenCalled();
  });
});

describe("a picture that is dragged", () => {
  const isTarget = (at: string) =>
    cell(at).style.outline.includes("--c-hover-stroke");
  const isDimmed = (at: string) =>
    cell(at).querySelector(".grid-panel-dragged") !== null;
  /** As the hover is set once per frame. */
  const frame = () => new Promise((done) => requestAnimationFrame(done));

  it("is dimmed in its panel, but not while the figure shows it elsewhere", async () => {
    const state = figure("a", "b");
    await openInApp(state);
    const payload = serializeDrag({ panelId: state.panels[0]!.id });
    const data = {
      types: [DRAG_MIME],
      getData: () => payload,
      setData: () => {},
      dropEffect: "none",
    };
    fireEvent.dragStart(cell("0-0"), { dataTransfer: data });
    expect(isDimmed("0-0")).toBe(true);
    sendDrag("dragOver", cell("0-1"), [597, 153], data);
    await settled();
    await frame();
    await settled();
    expect(isTarget("0-1")).toBe(true);
    expect(isDimmed("0-0")).toBe(false);

    sendDrag("dragOver", mergeButton(), [597, 153], data);
    await frame();
    await settled();
    expect(isTarget("0-1")).toBe(false);
    expect(isDimmed("0-0")).toBe(true);
    fireEvent.dragEnd(cell("0-0"), { dataTransfer: data });
    expect(isDimmed("0-0")).toBe(false);
  });
});
