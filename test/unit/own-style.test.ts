import { describe, expect, it } from "vitest";
import type {
  Annotation,
  ScaleBarAnnotation,
  SymbolAnnotation,
  TextAnnotation,
} from "../../src/renderer/model/annotations";
import {
  figureReducer,
  resetOwnStyles,
  setLetterText,
  setOwnStyle,
  type FigureAction,
} from "../../src/renderer/model/figure-actions";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { DEFAULT_GLOBAL_STYLE } from "../../src/renderer/model/global-style";
import {
  idsWithOwnStyle,
  letterLook,
  scaleBarLook,
  symbolLook,
  textLook,
} from "../../src/renderer/model/own-style";

const TEXT: TextAnnotation = {
  id: "text",
  kind: "text",
  z: 5,
  x: 100,
  y: 50,
  text: "Control",
};
const SYMBOL: SymbolAnnotation = {
  id: "symbol",
  kind: "symbol",
  z: 1,
  symbolId: "shape-star",
  x: 300,
  y: 50,
  sizePx: 90,
  rotationDeg: 45,
};
const BAR: ScaleBarAnnotation = {
  id: "bar",
  kind: "scalebar",
  z: 10,
  panelId: "p1",
  lengthValue: 50,
  lengthUnit: "um",
};

const BLANK: FigureState = {
  ...initialFigureState(),
  panels: ["p1", "p2", "p3", "p4"].map((id, i) => ({
    id,
    row: Math.floor(i / 2),
    col: i % 2,
    rowSpan: 1,
    colSpan: 1,
  })),
  annotations: [TEXT, SYMBOL, BAR],
};

const run = (state: FigureState, ...actions: FigureAction[]): FigureState =>
  actions.reduce((s, action) => figureReducer(s, action), state);

const get = (state: FigureState, id: string): Annotation =>
  state.annotations.find((a) => a.id === id)!;

describe("the look of an element", () => {
  const { letters, text, symbols, scalebar } = DEFAULT_GLOBAL_STYLE;

  it("is the figure's when it sets nothing, and costs no new object", () => {
    expect(letterLook(DEFAULT_GLOBAL_STYLE, undefined)).toBe(letters);
    expect(letterLook(DEFAULT_GLOBAL_STYLE, { text: "Z" })).toBe(letters);
    expect(textLook(DEFAULT_GLOBAL_STYLE, TEXT)).toBe(text);
    expect(symbolLook(DEFAULT_GLOBAL_STYLE, SYMBOL)).toBe(symbols);
    expect(scaleBarLook(DEFAULT_GLOBAL_STYLE, BAR)).toBe(scalebar);
  });

  it("differs only in what it sets itself", () => {
    const halo = false;
    expect(
      letterLook(DEFAULT_GLOBAL_STYLE, { style: { halo, corner: "br" } }),
    ).toEqual({ ...letters, halo, corner: "br" });
    expect(
      textLook(DEFAULT_GLOBAL_STYLE, { ...TEXT, style: { bold: true } }),
    ).toEqual({ ...text, bold: true });
    expect(
      symbolLook(DEFAULT_GLOBAL_STYLE, {
        ...SYMBOL,
        style: { strokeWidthPx: 0 },
      }),
    ).toEqual({ ...symbols, strokeWidthPx: 0 });
    expect(
      scaleBarLook(DEFAULT_GLOBAL_STYLE, { ...BAR, style: { halo } }),
    ).toEqual({ ...scalebar, halo });
  });
});

describe("SET_OWN_STYLE", () => {
  it("gives each element only what its kind has", () => {
    const s = run(
      BLANK,
      setOwnStyle(["text", "symbol", "bar", "letter:p1", "ghost"], {
        color: "#FF0000",
        bold: true,
        fillMode: "outlined",
        corner: "tr",
      }),
    );
    const color = "#FF0000";
    expect(s.annotations).toEqual([
      { ...TEXT, style: { color, bold: true } },
      { ...SYMBOL, style: { color, fillMode: "outlined" } },
      { ...BAR, style: { color, corner: "tr" } },
    ]);
    expect(s.letterOverrides).toEqual({
      p1: { style: { color, bold: true, corner: "tr" } },
    });
  });

  it("keeps the others that it has, and takes one away that is undefined", () => {
    const ids = ["text", "letter:p2"];
    const s = run(
      BLANK,
      setOwnStyle(ids, { sizePt: 20, halo: false }),
      setOwnStyle(ids, { sizePt: undefined, bold: true }),
    );
    expect(get(s, "text").style).toEqual({ halo: false, bold: true });
    expect(s.letterOverrides.p2).toEqual({
      style: { halo: false, bold: true },
    });
  });

  it("leaves nothing behind once all is taken away again", () => {
    const ids = ["text", "symbol", "bar", "letter:p1"];
    const s = run(
      BLANK,
      setOwnStyle(ids, { color: "#FF0000" }),
      setOwnStyle(ids, { color: undefined }),
    );
    expect(s).toStrictEqual(BLANK);
  });

  it("is no change when nothing gets another setting", () => {
    const s = run(BLANK, setOwnStyle(["text", "letter:p1"], { bold: true }));
    for (const action of [
      setOwnStyle(["text", "letter:p1"], { bold: true }),
      setOwnStyle(["symbol"], { bold: true }),
      setOwnStyle(["bar"], { corner: undefined }),
      setOwnStyle(["ghost", "letter:ghost"], { color: "#FF0000" }),
      setOwnStyle([], { color: "#FF0000" }),
    ]) {
      expect(figureReducer(s, action)).toBe(s);
    }
  });
});

describe("RESET_OWN_STYLES", () => {
  it("lets elements follow again, and keeps what is no style", () => {
    const ids = ["text", "symbol", "bar", "letter:p1", "letter:p2"];
    const start = run(BLANK, setLetterText("p1", "Z"));
    const styled = run(
      start,
      setOwnStyle(ids, { color: "#FF0000", halo: false }),
    );
    expect(run(styled, resetOwnStyles(ids))).toStrictEqual(start);
  });

  it("touches only those it names, and is no change without a style", () => {
    const s = run(BLANK, setOwnStyle(["text", "bar"], { halo: false }));
    const reset = run(s, resetOwnStyles(["text"]));
    expect(get(reset, "text")).toEqual(TEXT);
    expect(get(reset, "bar").style).toEqual({ halo: false });
    expect(run(reset, resetOwnStyles(["text", "letter:p1", "ghost"]))).toBe(
      reset,
    );
  });
});

it("idsWithOwnStyle has the elements of a kind that set something", () => {
  const s = run(
    { ...BLANK, annotations: [TEXT, { ...TEXT, id: "other" }, SYMBOL, BAR] },
    setLetterText("p3", "Z"),
    setOwnStyle(["letter:p4", "letter:p2", "other", "symbol"], { halo: false }),
  );
  expect(idsWithOwnStyle(s, "letter")).toEqual(["letter:p2", "letter:p4"]);
  expect(idsWithOwnStyle(s, "text")).toEqual(["other"]);
  expect(idsWithOwnStyle(s, "symbol")).toEqual(["symbol"]);
  expect(idsWithOwnStyle(s, "scalebar")).toEqual([]);
});
