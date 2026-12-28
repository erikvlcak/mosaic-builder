// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, within } from "@testing-library/react";
import type { MosaicApi } from "../../src/preload/api";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import { openInApp, stubBrowser } from "../helpers/app";
import { figureWithScaleBar, image, label } from "../helpers/figures";
import { chooseForPanel, menu } from "../helpers/menus";

/** 2 × 2: a picture that can't be read, one that is loading, an empty and a hidden panel. */
const FIGURE = ((): FigureState => {
  const blank = initialFigureState();
  const imageIds = ["broken", "cells"];
  return {
    ...blank,
    pool: imageIds.map(image),
    panels: blank.panels.map((panel, i) => {
      const imageId = imageIds[i];
      if (imageId !== undefined) {
        return { ...panel, imageId, transform: DEFAULT_TRANSFORM };
      }
      return i === 3 ? { ...panel, hidden: true } : panel;
    }),
    annotations: [label("low", 60, 450), label("high", 500, 60)],
  };
})();

const openImages = vi.fn<MosaicApi["openImages"]>();

stubBrowser();
beforeEach(() => {
  openImages.mockReset().mockResolvedValue({ canceled: true });
});

const stops = () =>
  within(screen.getByRole("listbox", { name: "Panels" })).getAllByRole(
    "option",
  );
const focused = () => document.activeElement?.getAttribute("aria-label");
const selected = () =>
  stops()
    .filter((stop) => stop.getAttribute("aria-selected") === "true")
    .map((stop) => stops().indexOf(stop));

/** As Tab does it: jsdom doesn't move the focus itself. */
function tabTo(el: HTMLElement): void {
  fireEvent.keyDown(document.activeElement!, { key: "Tab" });
  act(() => el.focus());
}
const press = (key: string, more: object = {}) =>
  fireEvent.keyDown(document.activeElement!, { key, ...more });

const open = (figure: FigureState = FIGURE) =>
  openInApp(figure, {
    openImages,
    loadWorkingCopy: (path) =>
      path.includes("broken")
        ? Promise.resolve({
            ok: false,
            reason: "unreadable",
            message: "no",
          } as never)
        : new Promise(() => {}),
  });

describe("the figure for a screen reader (F-5.32)", () => {
  it("is an image with a name, and says what stands in each panel", async () => {
    await open();
    expect(
      screen.getByRole("img", { name: "Figure with 4 panels" }),
    ).toBeTruthy();
    expect(stops().map((stop) => stop.getAttribute("aria-label"))).toEqual([
      "Panel A, row 1, column 1: broken.png, can't be read",
      "Panel B, row 1, column 2: cells.png, loading",
      "Panel C, row 2, column 1: empty",
      "Panel, row 2, column 2: hidden",
    ]);
  });

  it("says how many labels of an image are out of view, as the image itself does", async () => {
    const on = (imageId: string, imgU: number, x: number, y: number) => ({
      ...label(`${imageId}-${imgU}`, x, y),
      imageId,
      anchor: { imgU, imgV: 0.5 },
    });
    await open({
      ...FIGURE,
      panels: FIGURE.panels.map((panel, i) =>
        i === 0
          ? {
              ...panel,
              transform: {
                ...DEFAULT_TRANSFORM,
                crop: { x: 0, y: 0, w: 0.5, h: 1 },
              },
            }
          : panel,
      ),
      annotations: [
        on("broken", 0.9, 350, 150),
        on("cells", 0.01, 420, 150),
        on("cells", 0.5, 600, 150),
        on("cells", 0.99, 780, 150),
      ],
    });
    const said = () =>
      stops()
        .slice(0, 2)
        .map((stop) => stop.getAttribute("aria-label")!.split(": ")[1]);
    const badges = () =>
      screen.queryAllByText(/labels? hidden$/).map((el) => el.textContent);
    expect(said()).toEqual([
      "broken.png, can't be read, 1 label hidden",
      "cells.png, loading",
    ]);
    expect(badges()).toEqual(["1 label hidden"]);

    // Its left and right edge are out of the panel then.
    chooseForPanel(screen.getByTestId("panel-0-1"), "Fill");
    expect(said()[1]).toBe("cells.png, loading, 2 labels hidden");
    expect(badges()).toEqual(["1 label hidden", "2 labels hidden"]);
    fireEvent.click(screen.getByTestId("undo-btn"));
    expect(said()[1]).toBe("cells.png, loading");
    expect(badges()).toEqual(["1 label hidden"]);
  });
});

describe("panels by keyboard (F-5.29)", () => {
  it("are one stop of the Tab key, and the arrow keys select the next one", async () => {
    await open();
    expect(stops().map((stop) => stop.tabIndex)).toEqual([0, -1, -1, -1]);
    tabTo(stops()[0]!);
    expect(selected()).toEqual([0]);
    press("ArrowDown");
    expect(focused()).toMatch(/^Panel C/);
    expect(selected()).toEqual([2]);
    expect(stops().map((stop) => stop.tabIndex)).toEqual([-1, -1, 0, -1]);
    press("ArrowLeft");
    expect(selected()).toEqual([2]);
    press("ArrowRight");
    expect(selected()).toEqual([3]);
    press("F10", { shiftKey: true });
    expect(menu()?.getAttribute("aria-label")).toBe("Hidden panel");
  });

  it("take an image with Enter when they are empty", async () => {
    await open();
    tabTo(stops()[0]!);
    press("ArrowDown");
    press("Enter");
    expect(openImages).toHaveBeenCalledOnce();
  });

  it("are marked with Shift and the arrow keys, and merged with M", async () => {
    await open();
    tabTo(stops()[0]!);
    press("ArrowRight", { shiftKey: true });
    expect(selected()).toEqual([0, 1]);
    press("m");
    expect(stops()).toHaveLength(3);
    expect(focused()).toMatch(/^Panel A, row 1, column 1: broken\.png/);
    expect(selected()).toEqual([0]);
  });

  it("come back with Enter once they were deleted", async () => {
    const { panels, ...rest } = initialFigureState();
    await open({ ...rest, panels: panels.slice(1) });
    expect(stops()[0]!.getAttribute("aria-label")).toBe(
      "Deleted panel, row 1, column 1",
    );
    tabTo(stops()[0]!);
    press("Enter");
    expect(focused()).toMatch(/^Panel A, row 1, column 1: empty/);
  });

  it("leave the arrow keys alone after a click elsewhere", async () => {
    await open();
    tabTo(stops()[0]!);
    fireEvent.pointerDown(document.body);
    press("ArrowRight");
    expect(focused()).toMatch(/^Panel A/);
  });
});

describe("labels by keyboard (F-5.29)", () => {
  const stopOf = (name: string, at = 0) =>
    screen.getAllByRole("button", { name })[at]!;
  const undo = () => fireEvent.click(screen.getByTestId("undo-btn"));
  const spot = (id: string) => {
    const { left, top } = screen.getByTestId(`anno-hit-${id}`).style;
    return [parseFloat(left), parseFloat(top)];
  };

  const pressedLabels = () =>
    screen
      .getAllByRole("button", { name: /^(Text|Letter) “/, pressed: true })
      .map((stop) => stop.getAttribute("aria-label"));

  it("are stops of the Tab key, each of which selects its label", async () => {
    await open();
    tabTo(stopOf("Text “hello”", 1));
    expect(screen.getByTestId("anno-selection-chrome-high")).toBeTruthy();
    expect(stopOf("Text “hello”", 1).getAttribute("aria-pressed")).toBe("true");
    expect(stopOf("Text “hello”", 0).getAttribute("aria-pressed")).toBe(
      "false",
    );
  });

  it("move with the arrow keys, ten times as far with Shift, as one step", async () => {
    await open();
    tabTo(stopOf("Text “hello”"));
    const [x, y] = spot("low") as [number, number];
    press("ArrowRight");
    press("ArrowRight");
    press("ArrowUp", { shiftKey: true });
    expect(spot("low")).toEqual([x + 2, y - 10]);
    undo();
    expect(spot("low")).toEqual([x, y]);
  });

  it("move in a step of their own when another one was moved just before", async () => {
    await open();
    const start = [spot("low"), spot("high")];
    tabTo(stopOf("Text “hello”", 0));
    press("ArrowRight");
    const moved = spot("low");
    tabTo(stopOf("Text “hello”", 1));
    press("ArrowRight");
    undo();
    expect([spot("low"), spot("high")]).toEqual([moved, start[1]]);
    undo();
    expect([spot("low"), spot("high")]).toEqual(start);
  });

  it("a scale bar goes to the corner in that direction", async () => {
    await open(figureWithScaleBar("/figs/cells.png", 200, 100));
    tabTo(stopOf("Scale bar, 50 µm"));
    /** As its window has it. */
    function corner(): string | null {
      press("Enter");
      const pressed = within(menu() as HTMLElement).getByRole("button", {
        pressed: true,
      });
      press("Escape");
      return pressed.getAttribute("aria-label");
    }
    expect(corner()).toBe("Bottom-right");
    press("ArrowUp");
    press("ArrowLeft");
    expect(corner()).toBe("Top-left");
  });

  it("open their window with Enter, which types nothing, and get the focus back", async () => {
    await open();
    tabTo(stopOf("Text “hello”"));
    expect(press("Enter")).toBe(false);
    expect(menu()?.getAttribute("aria-label")).toBe("Text");
    expect(menu()!.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBeInstanceOf(HTMLTextAreaElement);
    press("Escape");
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(stopOf("Text “hello”"));
  });

  it("are left alone by Enter after a click", async () => {
    await open();
    tabTo(stopOf("Text “hello”"));
    fireEvent.pointerDown(screen.getByTestId("anno-hit-low"));
    fireEvent.pointerUp(screen.getByTestId("anno-hit-low"));
    press("Enter");
    expect(menu()).toBeNull();
  });

  it("include the letters, which are selected and opened alike", async () => {
    await open();
    const letters = screen.getAllByRole("button", { name: /^Letter “/ });
    // The fourth panel is hidden.
    expect(letters.map((stop) => stop.getAttribute("aria-label"))).toEqual([
      "Letter “A”",
      "Letter “B”",
      "Letter “C”",
    ]);
    expect(letters.map((stop) => stop.tabIndex)).toEqual([0, 0, 0]);
    const id = `letter:${FIGURE.panels[1]!.id}`;
    const place = ({ style: { left, top } }: HTMLElement) => [left, top];
    expect(place(letters[1]!)).toEqual(
      place(screen.getByTestId(`anno-hit-${id}`)),
    );
    tabTo(letters[1]!);
    expect(pressedLabels()).toEqual(["Letter “B”"]);
    expect(press("Enter")).toBe(false);
    expect(menu()?.getAttribute("aria-label")).toBe("Letter");
    expect(focused()).toBe("Text");
  });

  it("have no letters while letters are off", async () => {
    const { letters } = FIGURE.globalStyle;
    await open({
      ...FIGURE,
      globalStyle: {
        ...FIGURE.globalStyle,
        letters: { ...letters, enabled: false },
      },
    });
    expect(screen.queryAllByRole("button", { name: /^Letter “/ })).toEqual([]);
  });
});
