// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import type { SymbolAnnotation } from "../../src/renderer/model/annotations";
import type { FigureState } from "../../src/renderer/model/figure-state";
import { openInApp, stubBrowser } from "../helpers/app";
import { figureWithScaleBar, label } from "../helpers/figures";

const SYMBOL: SymbolAnnotation = {
  id: "ring",
  kind: "symbol",
  z: 1,
  symbolId: "shape-circle",
  x: 600,
  y: 450,
  sizePx: 40,
  rotationDeg: 0,
  color: "#000000",
  strokeWidthPx: 2,
  fillMode: "outlined",
  strokeStyle: "solid",
};

/** A picture at the top left with a scale bar, a text, a symbol, and letters. */
const FIGURE = ((): FigureState => {
  const figure = figureWithScaleBar("/figs/cells.png", 200, 100);
  return {
    ...figure,
    annotations: [...figure.annotations, label("words", 60, 450), SYMBOL],
  };
})();
const LETTER = `letter:${FIGURE.panels[0]!.id}`;

/** The side panels, by their names. */
const beside = () =>
  screen
    .getAllByRole("complementary")
    .map((panel) => panel.getAttribute("aria-label"));
const selectedLabels = () =>
  screen
    .queryAllByRole("button", {
      name: /^(Letter|Text|Symbol|Scale bar)\b/,
      pressed: true,
    })
    .map((stop) => stop.getAttribute("aria-label"));
const selectedPanels = () =>
  within(screen.getByRole("listbox", { name: "Panels" }))
    .queryAllByRole("option", { selected: true })
    .map((stop) => stop.getAttribute("aria-label"));

stubBrowser();
beforeEach(() => openInApp(FIGURE));

describe("nothing opens beside the figure (one place for settings, design D1)", () => {
  it.each([
    ["a letter", LETTER, /^Letter “A”/],
    ["a text", "words", /^Text “hello”/],
    ["a symbol", "ring", /^Symbol/],
    ["a scale bar", "bar", /^Scale bar/],
  ])("for a click on %s", (_, id, name) => {
    const hit = screen.getByTestId(`anno-hit-${id}`);
    fireEvent.pointerDown(hit, { button: 0 });
    fireEvent.pointerUp(hit, { button: 0 });
    fireEvent.click(hit);
    expect(selectedLabels()).toEqual([expect.stringMatching(name)]);
    expect(beside()).toEqual(["Images"]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each([
    ["an image", "panel-0-0", /^Panel A/],
    ["an empty panel", "panel-0-1", /^Panel B/],
  ])("for a click on %s", (_, id, name) => {
    fireEvent.click(screen.getByTestId(id));
    expect(selectedPanels()).toEqual([expect.stringMatching(name)]);
    expect(beside()).toEqual(["Images"]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each(["text", "symbol", "scalebar"])("for the tool %s", (id) => {
    const tool = screen.getByTestId(`anno-tool-${id}`);
    fireEvent.click(tool);
    expect(tool.getAttribute("aria-pressed")).toBe("true");
    expect(beside()).toEqual(["Images"]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
