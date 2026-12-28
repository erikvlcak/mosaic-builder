// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { MosaicApi } from "../../src/preload/api";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import { App } from "../../src/renderer/App";
import { projectOf, settingsOf, stubApi, stubBrowser } from "../helpers/app";
import { image, label } from "../helpers/figures";

/** 2 × 2, columns 12–394 and 406–788, with two pictures at the top. */
const FIGURE = ((): FigureState => {
  const blank = initialFigureState();
  const transform = { ...DEFAULT_TRANSFORM, zoom: 2 };
  return {
    ...blank,
    pool: ["a", "b"].map(image),
    panels: blank.panels.map((panel, i) => {
      const imageId = ["a", "b"][i];
      return imageId === undefined ? panel : { ...panel, imageId, transform };
    }),
    annotations: [label("low", 60, 450)],
  };
})();

const saveProject = vi.fn<MosaicApi["saveProject"]>();
let send: ReturnType<typeof stubApi>;

stubBrowser();

beforeEach(async () => {
  saveProject.mockReset().mockResolvedValue({
    ok: true,
    filePath: "/figs/a.mosaic",
    version: "v2",
  });
  send = stubApi({
    saveProject,
    loadProject: () => Promise.resolve(projectOf(FIGURE)),
  });
  render(<App />);
  await send("menu:open");
});

async function figure(): Promise<FigureState> {
  await send("menu:save");
  return saveProject.mock.lastCall![0].file.state as FigureState;
}
const first = async () => (await figure()).panels[0]!;

const panel = (at = "0-0") => screen.getByTestId(`panel-${at}`);
const isFraming = () => screen.queryByTestId("frame-chrome") !== null;
const isPanning = () => screen.queryByText(/^Panning/) !== null;
const canRedo = () =>
  !screen.getByTestId<HTMLButtonElement>("redo-btn").disabled;
const undoButton = () => screen.getByTestId("undo-btn");
const saveButton = () => screen.getByTestId("save-project");
const inGutter = (name: string) => settingsOf("Gutter").getByLabelText(name);
const outerGutter = () => inGutter("Outer gutter");

/** As a browser does it: the press moves the focus. */
function click(el: HTMLElement): void {
  fireEvent.pointerDown(el, { button: 0 });
  act(() => {
    if (el.tabIndex >= 0) el.focus();
    else (document.activeElement as HTMLElement | null)?.blur();
  });
  fireEvent.pointerUp(el, { button: 0 });
  fireEvent.click(el);
}
function tabTo(el: HTMLElement): void {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Tab" });
  act(() => el.focus());
}
const target = () => document.activeElement ?? document.body;
/** Whether the browser goes on with it, for example presses the button. */
const keyDown = (key: string, more = {}): boolean =>
  fireEvent.keyDown(target(), {
    key,
    code: key === " " ? "Space" : key,
    ...more,
  });
const letGoOfSpace = () =>
  fireEvent.keyUp(target(), { key: " ", code: "Space" });

describe("Space", () => {
  it("presses the button that was reached with Tab", () => {
    tabTo(saveButton());
    expect(keyDown(" ")).toBe(true);
    expect(isPanning()).toBe(false);
  });

  it("ticks the box that was reached with Tab", () => {
    tabTo(outerGutter());
    expect(keyDown(" ")).toBe(true);
    expect(isPanning()).toBe(false);
  });

  it.each([
    ["button", undoButton],
    ["box", outerGutter],
  ])(
    "moves the view after a click on a %s, however long it is held",
    (_, el) => {
      click(el());
      // Prevented every time: the browser would press it when Space is let go.
      expect(keyDown(" ")).toBe(false);
      expect(keyDown(" ", { repeat: true })).toBe(false);
      expect(isPanning()).toBe(true);
      // The drag that moves the view takes the focus away.
      act(() => el().blur());
      expect(keyDown(" ", { repeat: true })).toBe(false);
      letGoOfSpace();
      expect(isPanning()).toBe(false);
    },
  );

  it("is a space in a text field", () => {
    const gutter = inGutter("Width");
    click(gutter);
    expect(keyDown(" ")).toBe(true);
    expect(isPanning()).toBe(false);
  });
});

describe("after a click on a control that takes no text", () => {
  it("the keys act on the selected picture", async () => {
    click(panel());
    click(outerGutter());
    keyDown("r");
    expect((await first()).transform!.rotation).toBe(90);
    keyDown("Enter");
    expect(isFraming()).toBe(true);
    keyDown("ArrowRight");
    expect((await first()).transform!.panX).not.toBe(0);
    keyDown("Escape");
    expect(isFraming()).toBe(false);
    keyDown("Delete");
    expect((await first()).imageId).toBeUndefined();
  });

  it("a list keeps its keys only when it was reached with Tab", async () => {
    click(panel());
    const list = settingsOf("Letters").getByLabelText("Pattern");
    click(list);
    keyDown("r");
    expect((await first()).transform!.rotation).toBe(90);
    tabTo(list);
    keyDown("r");
    keyDown("Enter");
    expect(isFraming()).toBe(false);
    expect((await first()).transform!.rotation).toBe(90);
  });
});

describe("with a label selected", () => {
  function clickLabel(): void {
    const el = screen.getByTestId("anno-hit-low");
    fireEvent.pointerDown(el, { button: 0, clientX: 62, clientY: 452 });
    fireEvent.pointerUp(el, { button: 0, clientX: 62, clientY: 452 });
  }

  it.each(["r", "h", "v", "0"])("%s leaves the picture alone", async (key) => {
    click(panel());
    clickLabel();
    const before = await figure();
    keyDown(key);
    expect(await figure()).toEqual(before);
  });

  it("a click on a picture selects the picture alone", async () => {
    clickLabel();
    click(panel("0-1"));
    expect(
      screen.getByRole("option", { selected: true }).getAttribute("aria-label"),
    ).toMatch(/^Panel B/);
    expect(
      screen.queryByRole("button", { name: /^Text “/, pressed: true }),
    ).toBeNull();
    keyDown("r");
    keyDown("Delete");
    const { panels, annotations } = await figure();
    expect(panels[1]!.imageId).toBeUndefined();
    expect(annotations).toHaveLength(1);
  });
});

describe("Undo during a drag", () => {
  type Point = [clientX: number, clientY: number];
  const at = ([clientX, clientY]: Point) => ({
    button: 0,
    pointerId: 1,
    clientX,
    clientY,
  });
  const undo = () => keyDown("z", { ctrlKey: true });

  it.each<[string, () => HTMLElement, Point, Point, Point]>([
    [
      "a label",
      () => screen.getByTestId("anno-hit-low"),
      [62, 452],
      [102, 452],
      [106, 452],
    ],
    [
      "an edge between columns",
      () => screen.getByTestId("track-handle-col-0"),
      [400, 100],
      [450, 100],
      [454, 100],
    ],
    [
      "a framed picture",
      () => {
        click(panel());
        fireEvent.doubleClick(panel());
        return panel();
      },
      [100, 100],
      [140, 100],
      [144, 100],
    ],
  ])("of %s ends it", async (_, grab, from, to, further) => {
    click(outerGutter());
    const before = await figure();
    const el = grab();
    fireEvent.pointerDown(el, at(from));
    fireEvent.pointerMove(el, at(to));
    undo();
    expect(await figure()).toEqual(before);
    fireEvent.pointerMove(el, at(further));
    fireEvent.pointerUp(el, at(further));
    expect(await figure()).toEqual(before);
    // The step before is still there to be undone, and nothing to redo.
    expect(canRedo()).toBe(false);
    undo();
    expect(await figure()).not.toEqual(before);
    expect(canRedo()).toBe(true);
  });

  it("takes back nothing else, and keeps what Redo has", async () => {
    click(outerGutter());
    click(panel());
    keyDown("r");
    undo();
    const before = await figure();
    const el = screen.getByTestId("anno-hit-low");
    fireEvent.pointerDown(el, at([62, 452]));
    undo();
    fireEvent.pointerUp(el, at([62, 452]));
    expect(await figure()).toEqual(before);
    expect(canRedo()).toBe(true);
  });
});
