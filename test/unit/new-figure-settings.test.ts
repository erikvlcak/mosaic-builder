// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  readNewFigureSettings,
  saveNewFigureSettings,
} from "../../src/renderer/new-figure-storage";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { figureWithScaleBar } from "../helpers/figures";

const KEY = "mosaic-new-figures";
const BLANK = initialFigureState();
const { letters, text, symbols, scalebar } = BLANK.globalStyle;

const SETTINGS = {
  globalStyle: {
    letters: { ...letters, enabled: false, corner: "br" as const },
    text: { ...text, sizePt: 20 },
    symbols: { ...symbols, newSizePx: 90 },
    scalebar: { ...scalebar, showLabel: false },
  },
  letterPattern: "numeric" as const,
  gutterPx: 30,
  gutterColor: "#112233",
  outerGutter: false,
};

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("the settings for new figures (B16)", () => {
  it("are the five sections of the figure, and nothing that is in it", () => {
    const figure: FigureState = {
      ...figureWithScaleBar("/figs/cells.png", 200, 100),
      ...SETTINGS,
      rows: 1,
      letterOverrides: { [BLANK.panels[0]!.id]: { text: "Z" } },
    };
    expect(saveNewFigureSettings(figure)).toBe(true);
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(SETTINGS);

    const { panels, ...created } = initialFigureState(readNewFigureSettings());
    const { panels: blankPanels, ...blank } = BLANK;
    expect(created).toEqual({ ...blank, ...SETTINGS });
    expect(panels).toHaveLength(blankPanels.length);
  });

  it("are none as long as nothing was saved", () => {
    expect(readNewFigureSettings()).toBeNull();
  });

  it("leave out what else is stored with them", () => {
    localStorage.setItem(KEY, JSON.stringify({ ...SETTINGS, rows: 3 }));
    expect(readNewFigureSettings()).toEqual(SETTINGS);
  });

  const without = (field: keyof typeof SETTINGS) => ({
    ...SETTINGS,
    [field]: undefined,
  });
  it.each<[string, unknown]>([
    ["no object", "blue"],
    ["a list", [SETTINGS]],
    ["no style", without("globalStyle")],
    [
      "a style without text",
      { ...SETTINGS, globalStyle: { letters, symbols, scalebar } },
    ],
    [
      "a size of 0",
      {
        ...SETTINGS,
        globalStyle: { ...SETTINGS.globalStyle, text: { ...text, sizePt: 0 } },
      },
    ],
    ["no pattern", without("letterPattern")],
    ["an unknown pattern", { ...SETTINGS, letterPattern: "greek" }],
    ["a gutter of -1 px", { ...SETTINGS, gutterPx: -1 }],
    ["a gutter with a name for its color", { ...SETTINGS, gutterColor: "red" }],
    // A project file may lack it. Here it would be a repair.
    ["no outer gutter", without("outerGutter")],
    ["a word for the outer gutter", { ...SETTINGS, outerGutter: "yes" }],
  ])("are none when %s is stored", (_, stored) => {
    localStorage.setItem(KEY, JSON.stringify(stored));
    expect(readNewFigureSettings()).toBeNull();
  });

  it("are none when what is stored is broken", () => {
    localStorage.setItem(KEY, JSON.stringify(SETTINGS).slice(0, -5));
    expect(readNewFigureSettings()).toBeNull();
  });

  it("say so when the computer doesn't store them", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("no storage");
    });
    expect(saveNewFigureSettings({ ...BLANK, ...SETTINGS })).toBe(false);
  });
});
