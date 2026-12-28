// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { MosaicApi } from "../../src/preload/api";
import type { FigureState } from "../../src/renderer/model/figure-state";
import { DEFAULT_GLOBAL_STYLE } from "../../src/renderer/model/global-style";
import { openInApp, settled, stubBrowser } from "../helpers/app";
import { figureWithScaleBar, label } from "../helpers/figures";
import { item, labelsWith, menu, openMenuOfPanel } from "../helpers/menus";

/** A picture at the top left, a text at the bottom left, and red symbols. */
const FIGURE: FigureState = {
  ...figureWithScaleBar("/figs/cells.png", 200, 100),
  annotations: [label("words", 60, 450)],
  globalStyle: {
    ...DEFAULT_GLOBAL_STYLE,
    symbols: {
      ...DEFAULT_GLOBAL_STYLE.symbols,
      fillMode: "outlined",
      strokeStyle: "dashed",
      strokeWidthPx: 4,
      color: "#FF0000",
      newSizePx: 90,
    },
  },
};

const saveProject = vi.fn<MosaicApi["saveProject"]>();

stubBrowser();
beforeEach(() => {
  saveProject.mockReset().mockResolvedValue({
    ok: true,
    filePath: "/figs/a.mosaic",
    version: "v2",
  });
  return openInApp(FIGURE, { saveProject });
});

const tools = () => within(screen.getByRole("group", { name: "Add" }));
const tool = (name: string) => tools().getByRole("button", { name });
/** Which tool looks pressed; its gallery's shapes don't count. */
const pressedTools = () =>
  ["Text", "Symbol ▾", "Scale bar"].filter(
    (name) => tool(name).getAttribute("aria-pressed") === "true",
  );
const isGalleryOpen = () =>
  screen.queryByRole("dialog", { name: "Choose a symbol" }) !== null;
const gallery = () =>
  within(screen.getByRole("dialog", { name: "Choose a symbol" }));
const shape = (name: string) => gallery().getByRole("button", { name });
const pressedShapes = () =>
  gallery()
    .queryAllByRole("button", { pressed: true })
    .map((button) => button.getAttribute("aria-label"));
const selectedLabels = () => labelsWith("anno-selection-chrome");

/** As a browser does it: the press moves the focus, and what it hit can go. */
function press(el: Element, more = {}): void {
  const at = { button: 0, ...more };
  fireEvent.pointerDown(el, at);
  act(() => {
    const button = el.closest("button");
    if (button?.isConnected) button.focus();
    else (document.activeElement as HTMLElement | null)?.blur();
  });
  if (!el.isConnected) return;
  fireEvent.pointerUp(el, at);
  fireEvent.click(el, at);
}
/** On an empty panel. */
const pressFigure = (more = {}) =>
  press(screen.getByTestId("annotation-layer"), {
    clientX: 600,
    clientY: 450,
    ...more,
  });
const pressEsc = () =>
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });

/** The symbols of the figure, as Save writes them. */
async function symbols() {
  fireEvent.click(screen.getByTestId("save-project"));
  await settled();
  const { annotations } = saveProject.mock.lastCall![0].file.state;
  return annotations.filter((a) => a.kind === "symbol");
}

describe("the Add group (one place for settings, design D15)", () => {
  it("has the three tools, and a click selects while none is pressed", () => {
    expect(
      tools()
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["Text", "Symbol ▾", "Scale bar"]);
    expect(pressedTools()).toEqual([]);
    press(screen.getByTestId("anno-hit-words"));
    expect(selectedLabels()).toEqual(["words"]);
  });

  it.each(["Text", "Symbol ▾", "Scale bar"])(
    "a second click on %s turns it off, and so does Esc",
    (name) => {
      press(tool(name));
      expect(pressedTools()).toEqual([name]);
      press(tool(name));
      expect(pressedTools()).toEqual([]);
      expect(isGalleryOpen()).toBe(false);

      press(tool(name));
      if (name === "Symbol ▾") pressEsc();
      expect(pressedTools()).toEqual([name]);
      pressEsc();
      expect(pressedTools()).toEqual([]);
    },
  );

  describe("Text, while a new text is typed", () => {
    const field = () => screen.getByTestId("anno-text-input");
    function typeNew(words: string, more = {}): void {
      press(tool("Text"));
      pressFigure(more);
      act(() => field().focus());
      fireEvent.change(field(), { target: { value: words } });
      expect(pressedTools()).toEqual(["Text"]);
    }
    const texts = () => screen.getAllByTestId(/^anno-hit-(?!letter)/).length;

    it.each([
      ["nothing", "", false, 1],
      ["words", "Control", false, 2],
      ["words, for one of several texts", "Control", true, 2],
    ])(
      "is turned off by a click with %s typed",
      (_, words, shiftKey, count) => {
        typeNew(words, { shiftKey });
        press(tool("Text"));
        expect(screen.queryByTestId("anno-text-input")).toBeNull();
        expect(texts()).toBe(count);
        expect(pressedTools()).toEqual([]);

        press(tool("Text"));
        expect(pressedTools()).toEqual(["Text"]);
      },
    );

    it("gives way to another tool that is clicked", () => {
      typeNew("Control");
      press(tool("Scale bar"));
      expect(texts()).toBe(2);
      expect(pressedTools()).toEqual(["Scale bar"]);
    });

    it.each(["{Enter}", " "])(
      "is armed again by the key %j, also after a press that was no click",
      async (key) => {
        const user = userEvent.setup();
        typeNew("Control");
        fireEvent.pointerDown(tool("Text"), { button: 0 });
        fireEvent.pointerUp(document.body, { button: 0 });
        expect(pressedTools()).toEqual([]);
        // Space is the button's only when Tab brought the focus there.
        fireEvent.keyDown(document.body, { key: "Tab" });
        act(() => tool("Text").focus());

        await user.keyboard(key);
        expect(pressedTools()).toEqual(["Text"]);
        await user.keyboard(key);
        expect(pressedTools()).toEqual([]);
      },
    );
  });
});

describe("the symbol gallery (one place for settings, design D16)", () => {
  it("arms a shape, which the next click places in the figure's style", async () => {
    press(tool("Symbol ▾"));
    expect(pressedShapes()).toEqual(["Filled arrow"]);
    press(shape("Circle"));
    expect(isGalleryOpen()).toBe(false);
    expect(pressedTools()).toEqual(["Symbol ▾"]);
    expect(document.activeElement).toBe(tool("Symbol ▾"));

    pressFigure();
    expect(pressedTools()).toEqual([]);
    const placed = await symbols();
    expect(placed).toEqual([
      expect.objectContaining({
        symbolId: "shape-circle",
        x: 600,
        y: 450,
        sizePx: 90,
      }),
    ]);
    expect(placed[0]).not.toHaveProperty("style");

    press(tool("Symbol ▾"));
    expect(pressedShapes()).toEqual(["Circle"]);
  });

  describe("a double-click on a shape", () => {
    const at = { button: 0, clientX: 600, clientY: 450 };
    /** What a browser sends for the first or second click at one spot. */
    function clickNr(detail: number, el: Element): void {
      const init = { ...at, detail };
      fireEvent.pointerDown(el, { ...init, detail: 0 });
      fireEvent.mouseDown(el, init);
      fireEvent.pointerUp(el, { ...init, detail: 0 });
      fireEvent.click(el, init);
      if (detail === 2) fireEvent.doubleClick(el, init);
    }
    const layer = () => screen.getByTestId("annotation-layer");
    beforeEach(() => {
      press(tool("Symbol ▾"));
      clickNr(1, shape("Circle"));
    });

    it("places nothing, and the next click places the shape", async () => {
      clickNr(2, layer());
      expect(isGalleryOpen()).toBe(false);
      expect(pressedTools()).toEqual(["Symbol ▾"]);
      expect(await symbols()).toEqual([]);

      clickNr(1, layer());
      expect(pressedTools()).toEqual([]);
      expect(await symbols()).toEqual([
        expect.objectContaining({ symbolId: "shape-circle", x: 600, y: 450 }),
      ]);
    });

    it("does nothing to a label below the gallery", () => {
      clickNr(2, screen.getByTestId("anno-hit-words"));
      expect(selectedLabels()).toEqual([]);
      expect(menu()).toBeNull();
      expect(pressedTools()).toEqual(["Symbol ▾"]);
    });
  });

  it.each([
    ["ends the tool", false, []],
    ["with Shift keeps it", true, ["Symbol ▾"]],
  ])(
    "a click on the figure closes it, places the pressed shape once, and %s",
    async (_, shiftKey, after) => {
      press(tool("Symbol ▾"));
      pressFigure({ shiftKey });
      expect(isGalleryOpen()).toBe(false);
      expect(pressedTools()).toEqual(after);
      expect(await symbols()).toEqual([
        expect.objectContaining({ symbolId: "arrow-filled-right", x: 600 }),
      ]);
    },
  );

  it("is closed by the button that opened it, and by another tool", () => {
    press(tool("Symbol ▾"));
    pressEsc();
    press(tool("Symbol ▾"));
    expect(isGalleryOpen()).toBe(false);
    expect(pressedTools()).toEqual([]);

    press(tool("Symbol ▾"));
    press(tool("Text"));
    expect(isGalleryOpen()).toBe(false);
    expect(pressedTools()).toEqual(["Text"]);
  });

  it("shows the shapes in the figure's style, and has no settings", () => {
    press(tool("Symbol ▾"));
    const path = shape("Circle").querySelector("path")!;
    expect(path.getAttribute("stroke")).toBe("#FF0000");
    expect(path.getAttribute("fill")).toBe("none");
    expect(path.hasAttribute("stroke-dasharray")).toBe(true);
    // Three times as wide, because the shapes are drawn small.
    expect(path.getAttribute("stroke-width")).toBe("12");
    expect(gallery().getAllByRole("group")).toHaveLength(1);
    for (const role of ["textbox", "combobox", "spinbutton", "checkbox"]) {
      expect(gallery().queryByRole(role)).toBeNull();
    }
  });

  it("gives its shape to “Symbol” in the menu of a panel too", async () => {
    press(tool("Symbol ▾"));
    press(shape("Circle"));
    openMenuOfPanel(screen.getByTestId("panel-0-0"));
    fireEvent.click(item("Symbol"));
    expect(await symbols()).toEqual([
      expect.objectContaining({ symbolId: "shape-circle" }),
    ]);
  });

  it("can be used with the keyboard", async () => {
    const user = userEvent.setup();
    press(screen.getByTestId("anno-hit-words"));
    act(() => tool("Text").focus());
    await user.keyboard("{Tab}{Enter}");
    expect(document.activeElement).toBe(shape("Filled arrow"));

    // The arrow keys are the gallery's, and don't move the selected label.
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(shape("Line"));
    expect(screen.getByTestId("undo-btn")).toHaveProperty("disabled", true);
    await user.keyboard("{Enter}");
    expect(isGalleryOpen()).toBe(false);
    expect(document.activeElement).toBe(tool("Symbol ▾"));
    expect(pressedTools()).toEqual(["Symbol ▾"]);

    await user.keyboard("{Escape}{Enter}");
    expect(document.activeElement).toBe(shape("Line"));
    await user.keyboard("{Escape}");
    expect(isGalleryOpen()).toBe(false);
    expect(document.activeElement).toBe(tool("Symbol ▾"));
    expect(pressedTools()).toEqual(["Symbol ▾"]);
  });

  it("closes when Tab leaves it, and the tool stays", async () => {
    const user = userEvent.setup();
    press(tool("Symbol ▾"));
    act(() => gallery().getAllByRole("button").at(-1)!.focus());
    await user.keyboard("{Tab}");
    expect(isGalleryOpen()).toBe(false);
    expect(document.activeElement).toBe(tool("Scale bar"));
    expect(pressedTools()).toEqual(["Symbol ▾"]);
  });

  it("closes with its tool when Shift+F10 opens a menu", () => {
    press(tool("Symbol ▾"));
    fireEvent.keyDown(tool("Symbol ▾"), { key: "F10", shiftKey: true });
    expect(menu()).not.toBeNull();
    expect(isGalleryOpen()).toBe(false);
    expect(pressedTools()).toEqual([]);
  });

  it("leaves the focus on its button when it is opened with the mouse", () => {
    press(tool("Symbol ▾"));
    expect(document.activeElement).toBe(tool("Symbol ▾"));
  });
});
