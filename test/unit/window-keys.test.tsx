// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { MosaicApi } from "../../src/preload/api";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import { App } from "../../src/renderer/App";
import { projectOf, stubApi, stubBrowser } from "../helpers/app";
import { image } from "../helpers/figures";
import { chooseForPanel } from "../helpers/menus";

/** 2 × 2, with a cropped and zoomed picture at the top left. */
const FIGURE = ((): FigureState => {
  const blank = initialFigureState();
  const [first, ...others] = blank.panels;
  const crop = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
  const transform = { ...DEFAULT_TRANSFORM, zoom: 2, crop };
  return {
    ...blank,
    pool: [image("a")],
    panels: [{ ...first!, imageId: "a", transform }, ...others],
  };
})();

/** jsdom has none. */
const execCommand = vi.fn<(command: string) => boolean>();
const saveProject = vi.fn<MosaicApi["saveProject"]>();
let send: ReturnType<typeof stubApi>;

stubBrowser();

beforeEach(async () => {
  Object.assign(document, { execCommand: execCommand.mockReset() });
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
const transform = async () => (await figure()).panels[0]!.transform!;

const panel = () => screen.getByTestId("panel-0-0");
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const stop = () => screen.getAllByRole("option")[0]!;
const isSelected = () => stop().getAttribute("aria-selected") === "true";
const isFraming = () => screen.queryByText(/^Framing/) !== null;

/** On what has the focus, as the browser does it. */
function key(name: string, more = {}): void {
  const code = name === " " ? "Space" : name;
  fireEvent.keyDown(document.activeElement ?? document.body, {
    key: name,
    code,
    ...more,
  });
}
function click(el: HTMLElement): void {
  act(() => el.focus());
  fireEvent.click(el);
}

const WINDOWS = ["Crop image", "Calibrate scale"] as const;
type Title = (typeof WINDOWS)[number];
const openWindow = (title: Title) =>
  chooseForPanel(
    panel(),
    title === "Crop image" ? "Crop…" : "Calibrate scale…",
  );
const shown = (title: Title) =>
  screen.queryByTestId(
    title === "Crop image" ? "crop-modal" : "calibration-modal",
  );

describe.each(WINDOWS)("with the window %s open", (title) => {
  beforeEach(() => {
    fireEvent.click(panel());
    openWindow(title);
  });

  it("it is announced, has the focus, and gives it back", () => {
    fireEvent.click(within(shown(title)!).getByText("Cancel"));
    act(() => stop().focus());
    openWindow(title);
    const el = shown(title)!;
    expect(screen.getByRole("dialog", { name: title })).toBe(el);
    expect(el.contains(document.activeElement)).toBe(true);
    fireEvent.click(within(el).getByText("Cancel"));
    expect(shown(title)).toBeNull();
    expect(document.activeElement).toBe(stop());
  });

  it.each(["0", "r", "h", "v", "Delete", "Backspace"])(
    "%s leaves the figure behind it alone",
    async (name) => {
      const before = await figure();
      key(name);
      expect(shown(title)).not.toBeNull();
      expect(await figure()).toEqual(before);
    },
  );

  it("Undo leaves the figure alone, from the keys and from the menu", async () => {
    fireEvent.click(within(shown(title)!).getByText("Cancel"));
    key("r");
    openWindow(title);
    key("z", { ctrlKey: true });
    await send("menu:undo");
    expect(execCommand).not.toHaveBeenCalled();
    expect((await transform()).rotation).toBe(90);
    fireEvent.click(within(shown(title)!).getByText("Cancel"));
    await send("menu:undo");
    expect((await transform()).rotation).toBe(0);
  });

  it("Esc closes the window and nothing else", () => {
    key("Escape");
    expect(shown(title)).toBeNull();
    expect(isSelected()).toBe(true);
  });

  it("Enter and Space are left to a button that has the focus", async () => {
    const before = await figure();
    const cancel = within(shown(title)!).getByText("Cancel");
    act(() => cancel.focus());
    // Not prevented: the browser presses the button.
    expect(fireEvent.keyDown(cancel, { key: "Enter" })).toBe(true);
    expect(fireEvent.keyDown(cancel, { key: " ", code: "Space" })).toBe(true);
    expect(shown(title)).not.toBeNull();
    expect(await figure()).toEqual(before);
  });
});

it("M merges no panels behind a window", async () => {
  fireEvent.click(panel(), { shiftKey: true });
  fireEvent.click(screen.getByTestId("panel-0-1"), { shiftKey: true });
  fireEvent.click(screen.getByTestId("crop-badge-0-0"));
  key("m");
  expect((await figure()).panels).toHaveLength(4);
  key("Escape");
  key("m");
  expect((await figure()).panels).toHaveLength(3);
});

it("Enter applies the crop from anywhere in its window", async () => {
  fireEvent.click(panel());
  openWindow("Crop image");
  fireEvent.click(screen.getByTestId("crop-reset"));
  act(() => (document.activeElement as HTMLElement).blur());
  act(() => shown("Crop image")!.focus());
  key("Enter");
  expect(shown("Crop image")).toBeNull();
  expect(isFraming()).toBe(false);
  expect((await transform()).crop).toBeUndefined();
});

it("the length has the focus after the second point, to type over", () => {
  fireEvent.click(panel());
  openWindow("Calibrate scale");
  const canvas = screen.getByTestId("calibration-canvas");
  const length = screen.getByTestId<HTMLInputElement>("calibration-length");
  const select = vi.spyOn(length, "select");
  fireEvent.click(canvas, { clientX: 1, clientY: 1 });
  expect(document.activeElement).not.toBe(length);
  fireEvent.click(canvas, { clientX: 15, clientY: 1 });
  expect(document.activeElement).toBe(length);
  expect(select).toHaveBeenCalled();
});

it("Undo in the length is for the typing", async () => {
  fireEvent.click(panel());
  openWindow("Calibrate scale");
  act(() => screen.getByTestId("calibration-length").focus());
  await send("menu:undo");
  await send("menu:redo");
  expect(execCommand.mock.calls).toEqual([["undo"], ["redo"]]);
});

describe("while framing", () => {
  beforeEach(() => {
    fireEvent.click(panel());
    fireEvent.doubleClick(panel());
    expect(isFraming()).toBe(true);
  });

  it.each(WINDOWS)("%s gets the keys, then framing goes on", async (title) => {
    openWindow(title);
    const before = await figure();
    key("ArrowRight");
    key("+");
    expect(await figure()).toEqual(before);
    key("Escape");
    expect(shown(title)).toBeNull();
    expect(isFraming()).toBe(true);
    key("Escape");
    expect(isFraming()).toBe(false);
  });

  it("Enter presses the button that has the focus", () => {
    const save = screen.getByTestId("save-project");
    act(() => save.focus());
    expect(fireEvent.keyDown(save, { key: "Enter" })).toBe(true);
    expect(isFraming()).toBe(true);
    act(() => save.blur());
    key("Enter");
    expect(isFraming()).toBe(false);
  });

  it.each([
    ["a STYLE popover", () => button(/^Letters/)],
    ["the Export menu", () => screen.getByTestId("export-menu-toggle")],
  ])("Esc closes %s first", (_, toggle) => {
    click(toggle());
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    key("Escape");
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(isFraming()).toBe(true);
  });
});

it("Esc closes the Export menu and keeps the selection", () => {
  fireEvent.click(panel());
  click(screen.getByTestId("export-menu-toggle"));
  key("Escape");
  expect(screen.queryByTestId("export-png-btn")).toBeNull();
  expect(isSelected()).toBe(true);
});
