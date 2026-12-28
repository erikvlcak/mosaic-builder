// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  isInaccessible,
  render,
  screen,
  within,
} from "@testing-library/react";
import { App } from "../../src/renderer/App";
import { FigureSettings } from "../../src/renderer/components/FigureSettings/FigureSettings";
import type { FigureSettingsView } from "../../src/renderer/hooks/useFigureSettings";
import type {
  Annotation,
  ScaleBarAnnotation,
  SymbolAnnotation,
} from "../../src/renderer/model/annotations";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import {
  figureReducer,
  setPanelTransform,
} from "../../src/renderer/model/figure-actions";
import type { GlobalAnnoStyle } from "../../src/renderer/model/global-style";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import { useHistoryReducer } from "../../src/renderer/state/use-history-reducer";
import { projectOf, settingsOf, stubApi, stubBrowser } from "../helpers/app";
import { figureWithScaleBar, image, label } from "../helpers/figures";
import { isGray, item, menu, openMenuOf } from "../helpers/menus";

const symbol = (id: string): SymbolAnnotation => ({
  id,
  kind: "symbol",
  z: 1,
  symbolId: "shape-circle",
  x: 600,
  y: 450,
  sizePx: 40,
  rotationDeg: 0,
});

describe("the sections", () => {
  let state: FigureState;
  const BLANK = initialFigureState();
  const ALL_UNFOLDED: FigureSettingsView = {
    isOpen: true,
    unfolded: new Set(["letters", "text", "symbols", "scalebars", "gutter"]),
    toShow: null,
    setOpen: () => {},
    toggle: () => {},
    show: () => {},
    onShown: () => {},
  };

  function Page({ start }: { start: FigureState }): JSX.Element {
    const [now, dispatch, history] = useHistoryReducer(start);
    state = now;
    return (
      <>
        <button onClick={history.undo}>Undo</button>
        <FigureSettings
          state={now}
          dispatch={dispatch}
          onCommit={history.commit}
          view={ALL_UNFOLDED}
          onClose={() => {}}
          footer={<p>Below</p>}
        />
      </>
    );
  }
  const show = (start = BLANK) => render(<Page start={start} />);
  const undo = () => fireEvent.click(screen.getByText("Undo"));
  const section = (name: string) => within(screen.getByRole("group", { name }));

  afterEach(() => {
    vi.useRealTimers();
  });

  const COLOR = (name: string) => [name, `${name} hex`];
  const CORNERS = ["Top-left", "Top-right", "Bottom-left", "Bottom-right"];
  const TEXT_STYLE = [
    ...["Font", "Size", "Bold", "Italic", ...COLOR("Color")],
    ...[...COLOR("Background"), "Background transparent", "Halo"],
  ];
  it.each([
    [
      "Letters",
      ["Show letters", "Pattern", ...TEXT_STYLE, ...CORNERS, "Padding"],
    ],
    ["Text", TEXT_STYLE],
    [
      "Symbols",
      [
        ...["Filled", "Outlined", "Stroke style", "Stroke width"],
        ...[...COLOR("Color"), "Halo", "Size of new symbols"],
      ],
    ],
    [
      "Scale bars",
      [
        ...["Font", "Label size", "Thickness", ...COLOR("Color"), "Halo"],
        ...[...CORNERS, "Padding", "Show label"],
      ],
    ],
    [
      "Gutter",
      [
        ...["Width", ...COLOR("Color"), "Outer gutter"],
        "Make rows and columns equal",
      ],
    ],
  ])("%s has the design's settings in its order (D8)", (name, settings) => {
    show();
    const group = screen.getByRole("group", { name });
    const controls = group.querySelectorAll<
      HTMLButtonElement | HTMLInputElement | HTMLSelectElement
    >("button, input, select");
    expect(
      Array.from(
        controls,
        (el) =>
          el.getAttribute("aria-label") ??
          el.labels?.[0]?.textContent ??
          el.textContent,
      ),
    ).toEqual(settings);
    expect(group.querySelectorAll(":disabled")).toHaveLength(0);
  });

  it("the footer stands below the sections", () => {
    show();
    const gutter = screen.getByRole("group", { name: "Gutter" });
    expect(
      gutter.compareDocumentPosition(screen.getByText("Below")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
  });

  type Change = (name: string) => void;
  /** With the focus, as a browser has it, and then somewhere else. */
  function visit(name: string, field: string, act_: (el: Element) => void) {
    const el =
      section(name).queryByLabelText<HTMLElement>(field) ??
      section(name).getByRole("button", { name: field });
    act(() => el.focus());
    act_(el);
    act(() => el.blur());
  }
  const type =
    (field: string, value: string): Change =>
    (name) =>
      visit(name, field, (el) => fireEvent.input(el, { target: { value } }));
  const choose =
    (field: string, value: string): Change =>
    (name) =>
      visit(name, field, (el) => fireEvent.change(el, { target: { value } }));
  const click =
    (field: string): Change =>
    (name) =>
      visit(name, field, (el) => fireEvent.click(el));
  const look = <K extends keyof GlobalAnnoStyle>(
    kind: K,
    changed: Partial<GlobalAnnoStyle[K]>,
  ): Partial<FigureState> => ({
    globalStyle: {
      ...BLANK.globalStyle,
      [kind]: { ...BLANK.globalStyle[kind], ...changed },
    },
  });
  const COURIER = "Courier New, monospace";

  it.each<[string, string, Change, Partial<FigureState>]>([
    [
      "Letters",
      "Show letters",
      click("Show letters"),
      look("letters", { enabled: false }),
    ],
    [
      "Letters",
      "Pattern",
      choose("Pattern", "numeric"),
      { letterPattern: "numeric" },
    ],
    [
      "Letters",
      "Font",
      choose("Font", COURIER),
      look("letters", { font: COURIER }),
    ],
    ["Letters", "Size", type("Size", "16"), look("letters", { sizePt: 16 })],
    ["Letters", "Bold", click("Bold"), look("letters", { bold: false })],
    ["Letters", "Italic", click("Italic"), look("letters", { italic: true })],
    [
      "Letters",
      "Color",
      type("Color", "#112233"),
      look("letters", { color: "#112233" }),
    ],
    [
      "Letters",
      "Background",
      type("Background hex", "#11223380"),
      look("letters", { bgColor: "#11223380" }),
    ],
    ["Letters", "Halo", click("Halo"), look("letters", { halo: false })],
    [
      "Letters",
      "Corner",
      click("Bottom-right"),
      look("letters", { corner: "br" }),
    ],
    [
      "Letters",
      "Padding",
      type("Padding", "10"),
      look("letters", { paddingPx: 10 }),
    ],
    ["Text", "Font", choose("Font", COURIER), look("text", { font: COURIER })],
    ["Text", "Size", type("Size", "20"), look("text", { sizePt: 20 })],
    ["Text", "Bold", click("Bold"), look("text", { bold: true })],
    ["Text", "Italic", click("Italic"), look("text", { italic: true })],
    [
      "Text",
      "Color",
      type("Color", "#112233"),
      look("text", { color: "#112233" }),
    ],
    [
      "Text",
      "Background",
      type("Background", "#112233"),
      look("text", { bgColor: "#112233" }),
    ],
    ["Text", "Halo", click("Halo"), look("text", { halo: false })],
    [
      "Symbols",
      "Fill",
      click("Outlined"),
      look("symbols", { fillMode: "outlined" }),
    ],
    // Also while filled: the shapes that can't be filled go by it.
    [
      "Symbols",
      "Stroke style",
      choose("Stroke style", "dashed"),
      look("symbols", { strokeStyle: "dashed" }),
    ],
    [
      "Symbols",
      "Stroke width",
      type("Stroke width", "5"),
      look("symbols", { strokeWidthPx: 5 }),
    ],
    [
      "Symbols",
      "Color",
      type("Color", "#112233"),
      look("symbols", { color: "#112233" }),
    ],
    ["Symbols", "Halo", click("Halo"), look("symbols", { halo: false })],
    // The symbol of the figure keeps its size (D12).
    [
      "Symbols",
      "Size of new symbols",
      type("Size of new symbols", "90"),
      look("symbols", { newSizePx: 90 }),
    ],
    [
      "Scale bars",
      "Font",
      choose("Font", COURIER),
      look("scalebar", { font: COURIER }),
    ],
    [
      "Scale bars",
      "Label size",
      type("Label size", "14"),
      look("scalebar", { sizePt: 14 }),
    ],
    [
      "Scale bars",
      "Thickness",
      type("Thickness", "8"),
      look("scalebar", { thicknessPx: 8 }),
    ],
    [
      "Scale bars",
      "Color",
      type("Color", "#112233"),
      look("scalebar", { color: "#112233" }),
    ],
    ["Scale bars", "Halo", click("Halo"), look("scalebar", { halo: false })],
    [
      "Scale bars",
      "Corner",
      click("Top-left"),
      look("scalebar", { corner: "tl" }),
    ],
    [
      "Scale bars",
      "Padding",
      type("Padding", "12"),
      look("scalebar", { paddingPx: 12 }),
    ],
    [
      "Scale bars",
      "Show label",
      click("Show label"),
      look("scalebar", { showLabel: false }),
    ],
    ["Gutter", "Width", type("Width", "30"), { gutterPx: 30 }],
    ["Gutter", "Color", type("Color", "#aabbcc"), { gutterColor: "#AABBCC" }],
    ["Gutter", "Outer gutter", click("Outer gutter"), { outerGutter: false }],
  ])(
    "%s, %s changes the figure at once, in one undo step (B9)",
    (name, _, change, changed) => {
      const start = { ...BLANK, annotations: [symbol("s1")] };
      show(start);
      change(name);
      expect(state).toEqual({ ...start, ...changed });
      undo();
      expect(state).toEqual(start);
    },
  );

  it.each([
    ["Letters", "Size", 4, 144],
    ["Letters", "Padding", 0, 48],
    ["Text", "Size", 4, 144],
    ["Symbols", "Stroke width", 0.5, 32],
    ["Symbols", "Size of new symbols", 4, 2000],
    ["Scale bars", "Label size", 4, 48],
    ["Scale bars", "Thickness", 1, 32],
    ["Scale bars", "Padding", 0, 48],
    ["Gutter", "Width", 0, 40],
  ])("%s, %s goes from %s to %s", (name, field, min, max) => {
    show();
    const el = section(name).getByLabelText<HTMLInputElement>(field);
    for (const [typed, taken] of [
      ["-5", min],
      ["99999", max],
    ] as const) {
      fireEvent.input(el, { target: { value: typed } });
      fireEvent.blur(el);
      expect(el.value).toBe(String(taken));
    }
  });

  it("None takes a background away in a step of its own", () => {
    show({
      ...BLANK,
      ...look("letters", { bgColor: "#FFFFFF" }),
    });
    const none = section("Letters").getByLabelText("Background transparent");
    fireEvent.click(none);
    expect(none.getAttribute("aria-pressed")).toBe("true");
    expect(state.globalStyle.letters.bgColor).toBe("#FFFFFF00");
    type("Color", "#112233")("Letters");
    undo();
    expect(state.globalStyle.letters).toMatchObject({
      bgColor: "#FFFFFF00",
      color: "#FFFFFF",
    });
  });

  it.each([
    ["Letters", "letters"],
    ["Text", "text"],
  ] as const)(
    "%s: each press on None is a step, also back to where it began (D21)",
    (name, kind) => {
      show();
      fireEvent.click(section(name).getByLabelText("Italic"));
      const none = section(name).getByLabelText("Background transparent");
      fireEvent.click(none);
      fireEvent.click(none);
      const now = () => state.globalStyle[kind];
      expect(now()).toMatchObject({ bgColor: "#FFFFFF00", italic: true });
      undo();
      expect(now()).toMatchObject({ bgColor: "#FFFFFF", italic: true });
      undo();
      expect(now()).toMatchObject({ bgColor: "#FFFFFF00", italic: true });
      undo();
      expect(state).toEqual(BLANK);
    },
  );

  it("a transparent background that is typed ends with its visit", () => {
    show();
    const hex = section("Text").getByLabelText("Background hex");
    act(() => hex.focus());
    for (const value of ["#11223300", "#112233"])
      fireEvent.input(hex, { target: { value } });
    act(() => hex.blur());
    expect(state.globalStyle.text.bgColor).toBe("#112233");
    undo();
    expect(state).toEqual(BLANK);
  });

  it("takes two changes that come between two renders", () => {
    show();
    const text = section("Text");
    act(() => {
      fireEvent.click(text.getByLabelText("Bold"));
      fireEvent.click(text.getByLabelText("Italic"));
      fireEvent.click(section("Symbols").getByText("Outlined"));
    });
    expect(state.globalStyle).toMatchObject({
      text: { bold: true, italic: true },
      symbols: { fillMode: "outlined" },
    });
  });

  describe("one visit to a field is one undo step (D21)", () => {
    const sizes = () =>
      section("Text").getByLabelText<HTMLInputElement>("Size");
    const enter = (el: Element, value: string) =>
      fireEvent.input(el, { target: { value } });

    it("however long it pauses", () => {
      vi.useFakeTimers();
      show();
      act(() => sizes().focus());
      for (const value of ["1", "18", "180"]) {
        enter(sizes(), value);
        // As the arrows of the field do after each step.
        act(() => {
          sizes().dispatchEvent(new Event("change", { bubbles: true }));
          vi.advanceTimersByTime(5000);
        });
      }
      act(() => section("Text").getByLabelText("Color").focus());
      enter(section("Text").getByLabelText("Color"), "#112233");
      expect(state.globalStyle.text).toMatchObject({
        sizePt: 144,
        color: "#112233",
      });
      undo();
      expect(state.globalStyle.text).toMatchObject({
        sizePt: 144,
        color: "#000000",
      });
      undo();
      expect(state).toEqual(BLANK);
    });

    it("also when a width passes the one it began with", () => {
      const [first, ...others] = BLANK.panels;
      const pool = [{ ...image("wide"), width: 2000, height: 900 }];
      const panels = [
        { ...first!, imageId: "wide", transform: DEFAULT_TRANSFORM },
        ...others,
      ];
      // At its limit, the picture goes along with the size of its panel.
      const start = figureReducer(
        { ...BLANK, pool, panels },
        setPanelTransform(first!.id, { ...DEFAULT_TRANSFORM, panY: 9999 }),
      );
      show(start);
      const width = section("Gutter").getByLabelText("Width");
      act(() => width.focus());
      for (const value of ["13", "12", "11"]) enter(width, value);
      act(() => width.blur());
      expect(state.gutterPx).toBe(11);
      undo();
      expect(state).toEqual(start);
    });

    it("and to the color picker, which ends when it closes", () => {
      show();
      const color = section("Text").getByLabelText("Color");
      act(() => color.focus());
      for (const value of ["#110000", "#220000"]) enter(color, value);
      // Swallowed by React: it is the value of the last `input`.
      fireEvent.change(color);
      for (const value of ["#330000", "#440000"]) enter(color, value);
      undo();
      expect(state.globalStyle.text.color).toBe("#220000");
      undo();
      expect(state).toEqual(BLANK);
    });

    it("also with a look at another app in between", () => {
      show();
      act(() => sizes().focus());
      enter(sizes(), "20");
      const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
      fireEvent.blur(sizes());
      hasFocus.mockRestore();
      enter(sizes(), "24");
      act(() => sizes().blur());
      undo();
      expect(state).toEqual(BLANK);
    });

    it("but a toggle and a list are steps of their own, with the focus left on them", () => {
      show();
      const text = section("Text");
      enter(sizes(), "20");
      fireEvent.click(text.getByLabelText("Halo"));
      enter(sizes(), "24");
      const font = text.getByLabelText("Font");
      fireEvent.change(font, { target: { value: COURIER } });
      fireEvent.change(font, { target: { value: "Georgia, serif" } });
      undo();
      expect(state.globalStyle.text.font).toBe(COURIER);
      undo();
      expect(state.globalStyle.text).toMatchObject({ sizePt: 24, halo: false });
      undo();
      expect(state.globalStyle.text).toMatchObject({ sizePt: 20, halo: false });
      undo();
      expect(state.globalStyle.text).toMatchObject({ sizePt: 20, halo: true });
      undo();
      expect(state).toEqual(BLANK);
    });

    it("and Undo shows the old value at once, with the caret still there", () => {
      show();
      act(() => sizes().focus());
      enter(sizes(), "20");
      undo();
      expect(sizes().value).toBe("12");
      expect(document.activeElement).toBe(sizes());
      enter(sizes(), "30");
      act(() => sizes().blur());
      undo();
      expect(state).toEqual(BLANK);
    });
  });

  describe("elements with a style of their own (B12)", () => {
    const [p1, p2, p3] = BLANK.panels.map((p) => p.id) as [
      string,
      string,
      string,
    ];
    const bar = (id: string): ScaleBarAnnotation => ({
      id,
      kind: "scalebar",
      z: 1,
      panelId: p1,
      lengthValue: 50,
      lengthUnit: "um",
    });
    const own = <A extends Annotation>(a: A): A => ({
      ...a,
      style: { color: "#ff0000" },
    });
    const ONE: FigureState = {
      ...BLANK,
      letterOverrides: {
        [p1]: { text: "Q" },
        [p2]: { text: "R", style: { color: "#ff0000" } },
      },
      annotations: [
        ...[own(label("t1", 0, 0)), own(symbol("s1")), own(bar("b1"))],
        ...[label("t2", 0, 0), symbol("s2"), bar("b2")],
      ],
    };
    const TWO: FigureState = {
      ...ONE,
      letterOverrides: {
        ...ONE.letterOverrides,
        [p3]: { style: { halo: false } },
      },
      annotations: ONE.annotations.map(own),
    };

    it.each([
      [
        "Letters",
        "1 letter has its own style",
        "2 letters have their own style",
      ],
      ["Text", "1 text has its own style", "2 texts have their own style"],
      [
        "Symbols",
        "1 symbol has its own style",
        "2 symbols have their own style",
      ],
      [
        "Scale bars",
        "1 scale bar has its own style",
        "2 scale bars have their own style",
      ],
    ])("are counted under %s", (name, one, two) => {
      const { unmount } = show(BLANK);
      expect(section(name).queryByText(/own style/)).toBeNull();
      expect(section(name).queryByText("Reset all")).toBeNull();
      unmount();
      const second = show(ONE);
      expect(section(name).getByText(/own style/).textContent).toBe(one);
      second.unmount();
      show(TWO);
      expect(section(name).getByText(/own style/).textContent).toBe(two);
    });

    it("Reset all lets those of its section follow, in one step, and keeps typed letters", () => {
      show(TWO);
      const reset = section("Letters").getByText("Reset all");
      act(() => reset.focus());
      fireEvent.click(reset);
      const { annotations, letterOverrides } = TWO;
      expect(state).toEqual({
        ...TWO,
        letterOverrides: { [p1]: { text: "Q" }, [p2]: { text: "R" } },
      });
      expect(section("Letters").queryByText(/own style/)).toBeNull();
      // The button is gone, and the keyboard goes on from its section.
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Letters" }),
      );
      undo();
      expect(state.letterOverrides).toEqual(letterOverrides);
      fireEvent.click(section("Symbols").getByText("Reset all"));
      expect(state.annotations.map((a) => a.style !== undefined)).toEqual(
        annotations.map((a) => a.kind !== "symbol"),
      );
      undo();
      expect(state).toEqual(TWO);
    });
  });

  describe("Make rows and columns equal", () => {
    const equal = () =>
      section("Gutter").getByRole("button", {
        name: "Make rows and columns equal",
      });
    const rects = Object.fromEntries(
      BLANK.panels.map((p, i) => [p.id, { x: 0, y: i * 100, w: 90, h: 90 }]),
    );

    it.each([
      [
        "dragged columns",
        { kind: "uniform", colWeights: [0.7, 0.3], rowWeights: [0.5, 0.5] },
      ],
      [
        "dragged rows",
        { kind: "uniform", colWeights: [0.5, 0.5], rowWeights: [0.4, 0.6] },
      ],
      ["a free layout", { kind: "free", rects }],
    ])("evens out %s in one step", (_, given) => {
      const layout = given as unknown as FigureState["layout"];
      show({ ...BLANK, layout });
      expect(isGray(equal())).toBe(false);
      fireEvent.click(equal());
      expect(state.layout).toEqual(BLANK.layout);
      expect(isGray(equal())).toBe(true);
      undo();
      expect(state.layout).toEqual(layout);
    });

    it("is gray for equal ones, also after dragging a third back", () => {
      const third = 0.333333333333;
      const start: FigureState = {
        ...BLANK,
        layout: {
          kind: "uniform",
          colWeights: [third, 0.333333333334, 1 / 3],
          rowWeights: [1],
        },
      };
      show(start);
      expect(isGray(equal())).toBe(true);
      fireEvent.click(equal());
      expect(state).toBe(start);
    });
  });
});

describe("in the app", () => {
  const FIGURE = ((): FigureState => {
    const figure = figureWithScaleBar("/figs/cells.png", 200, 100);
    const [first, second, ...others] = figure.panels;
    const [bar] = figure.annotations as [ScaleBarAnnotation];
    return {
      ...figure,
      pool: [...figure.pool, { ...figure.pool[0]!, id: "cells2" }],
      panels: [
        first!,
        { ...second!, imageId: "cells2", transform: DEFAULT_TRANSFORM },
        ...others,
      ],
      annotations: [
        bar,
        { ...bar, id: "own", panelId: second!.id, style: { corner: "tr" } },
        label("words", 60, 450),
        symbol("ring"),
      ],
    };
  })();
  const LETTER = `letter:${FIGURE.panels[0]!.id}`;

  let send: ReturnType<typeof stubApi>;
  /** What was scrolled into view. */
  let shown: Element[];
  stubBrowser();
  beforeEach(async () => {
    shown = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      // The tab strip shows the tab in front.
      if (!this.matches(".tab")) shown.push(this);
    };
    send = stubApi({ loadProject: () => Promise.resolve(projectOf(FIGURE)) });
    render(<App />);
    await send("menu:open");
  });

  const panel = () =>
    screen.queryByRole("complementary", { name: "Figure settings" });
  const placeOf = (id: string) => {
    const { left, top } = screen.getByTestId(`anno-hit-${id}`).style;
    return { left, top: parseFloat(top) };
  };
  const titlesShown = () =>
    shown.map((el) => el.querySelector("button")?.textContent);
  const layerInFront = () =>
    screen
      .getAllByTestId("annotation-layer")
      .find((layer) => !isInaccessible(layer))!;
  const openGutterMenu = () =>
    fireEvent.contextMenu(layerInFront(), {
      clientX: 5,
      clientY: 5,
    });

  it.each<[string, string, () => void]>([
    ["Gutter settings…", "Gutter", openGutterMenu],
    [
      "Settings for all letters…",
      "Letters",
      () => openMenuOf(`anno-hit-${LETTER}`),
    ],
    ["Settings for all text…", "Text", () => openMenuOf("anno-hit-words")],
    ["Settings for all symbols…", "Symbols", () => openMenuOf("anno-hit-ring")],
    [
      "Settings for all scale bars…",
      "Scale bars",
      () => openMenuOf("anno-hit-bar"),
    ],
  ])(
    "%s opens the panel with its section unfolded and in view (B19)",
    (link, section, openMenu) => {
      openMenu();
      const last = Array.from(menu()!.querySelectorAll("button")).at(-1);
      expect(item(link)).toBe(last);
      fireEvent.click(item(link));
      expect(menu()).toBeNull();
      const group = () =>
        within(panel()!).queryByRole("group", { name: section });
      expect(group()).not.toBeNull();
      expect(titlesShown()).toEqual([section]);
      // Again, when it is unfolded already but maybe out of view.
      openMenu();
      fireEvent.click(item(link));
      expect(group()).not.toBeNull();
      expect(titlesShown()).toEqual([section, section]);
    },
  );

  it("only the tab in front scrolls, and only for a link (B-keep6)", async () => {
    await send("menu:new");
    openGutterMenu();
    fireEvent.click(item("Gutter settings…"));
    expect(shown).toHaveLength(1);
    expect(panel()!.contains(shown[0]!)).toBe(true);
    await send("menu:prev-tab");
    const button = screen.getByRole("button", { name: "Figure settings" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(panel()).not.toBeNull();
    expect(shown).toHaveLength(1);
  });

  it("Show letters hides them all, and leaves none selected", () => {
    const letters = () => screen.queryAllByTestId(/^anno-hit-letter/);
    const selected = () =>
      screen.queryAllByRole("button", { name: /^Letter “/, pressed: true });
    const hit = screen.getByTestId(`anno-hit-${LETTER}`);
    fireEvent.pointerDown(hit, { button: 0 });
    expect(selected()).toHaveLength(1);
    const box = settingsOf("Letters").getByLabelText("Show letters");
    fireEvent.click(box);
    expect(letters()).toHaveLength(0);
    fireEvent.click(box);
    expect(letters()).toHaveLength(4);
    expect(selected()).toEqual([]);
  });

  it("another corner moves the bars that follow, and none with its own (B14)", () => {
    const [bar, own] = [placeOf("bar"), placeOf("own")];
    fireEvent.click(settingsOf("Scale bars").getByLabelText("Top-left"));
    expect(placeOf("bar").top).toBeLessThan(bar.top);
    expect(placeOf("own")).toEqual(own);
  });

  it("shows the same whatever is selected (B1)", () => {
    for (const section of ["Letters", "Text", "Symbols", "Scale bars"]) {
      settingsOf(section);
    }
    const before = panel()!.innerHTML;
    for (const id of [LETTER, "words", "ring", "bar"]) {
      const hit = screen.getByTestId(`anno-hit-${id}`);
      fireEvent.pointerDown(hit, { button: 0 });
      fireEvent.pointerUp(hit, { button: 0 });
      expect(
        screen.getAllByRole("button", {
          name: /^(Letter|Text|Symbol|Scale bar)\b./,
          pressed: true,
        }),
      ).toHaveLength(1);
      expect(panel()!.innerHTML).toBe(before);
    }
  });
});
