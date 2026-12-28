// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import type { MenuTarget } from "../../src/renderer/interaction/intents";
import type {
  Annotation,
  ScaleBarAnnotation,
  SymbolAnnotation,
  TextAnnotation,
} from "../../src/renderer/model/annotations";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { openInApp, stubBrowser } from "../helpers/app";
import * as figures from "../helpers/figures";
import {
  chooseForPanel,
  control,
  isGray,
  item,
  menu,
  openMenuOf,
  renderMenu,
} from "../helpers/menus";

// Read once on import, for the glyph of the Delete key.
vi.hoisted(() =>
  Object.defineProperty(navigator, "userAgent", { value: "Macintosh" }),
);

const label = (id: string, y = 100): TextAnnotation => ({
  ...figures.label(id, 100, y),
  style: { color: "#ff0000" },
});

const symbol = (symbolId: string): SymbolAnnotation => ({
  id: "s1",
  kind: "symbol",
  z: 1,
  symbolId,
  x: 600,
  y: 100,
  sizePx: 40,
  rotationDeg: 0,
  style: { color: "#0000ff", fillMode: "outlined" },
});

const bar = (id: string): ScaleBarAnnotation => ({
  id,
  kind: "scalebar",
  z: 10,
  panelId: "p1",
  lengthValue: 100,
  lengthUnit: "um",
});

const inMenu = (selector: string) =>
  menu()!.querySelector<HTMLInputElement>(selector)!;
const words = () => inMenu("textarea");
const color = () => inMenu("input[type=color]");
const button = (name: string) => inMenu(`button[aria-label="${name}"]`);
const type = (text: string) =>
  fireEvent.input(words(), { target: { value: text } });
const pick = (hex: string) =>
  fireEvent.input(color(), { target: { value: hex } });

/** The menu's controls in their order; an item with its shortcut. */
const controls = () =>
  Array.from(
    menu()!.querySelectorAll(
      "button, input, select, textarea, [data-testid=symbol-grid]",
    ),
  )
    .filter((el) => !shapes()?.contains(el.parentElement))
    .map((el) =>
      el === shapes()
        ? "(shapes)"
        : (el.getAttribute("aria-label") ?? el.textContent),
    );
const shapes = () => menu()!.querySelector("[data-testid=symbol-grid]");

it("one with fields is a dialog, where they may stand (F-4.31)", async () => {
  await openInApp({
    ...initialFigureState(),
    annotations: [label("t1", 20)],
  });
  openMenuOf("anno-hit-t1");
  expect(menu()?.getAttribute("role")).toBe("dialog");
  expect(menu()?.getAttribute("aria-label")).toBe("Text");
  expect(menu()?.querySelector('[role^="menuitem"]')).toBeNull();
  expect(control("Halo").getAttribute("role")).toBe("checkbox");
});

describe("the items and their undo steps", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  let annotations: readonly Annotation[];
  const shown = <A extends Annotation>(index = 0) => annotations[index] as A;

  const undo = () => fireEvent.click(screen.getByText("Undo"));

  function open(...start: Annotation[]): void {
    const [first] = start as [Annotation];
    const target: MenuTarget =
      start.length === 1
        ? { kind: first.kind, annotationId: first.id }
        : { kind: "annotations", annotationIds: start.map((a) => a.id) };
    renderMenu({
      target,
      start: { ...initialFigureState(), annotations: start },
      onState: (now) => ({ annotations } = now),
    });
  }

  const COLOR = ["Color", "Color hex"];
  const stepper = (name: string) => [
    `Decrease ${name.toLowerCase()}`,
    name,
    `Increase ${name.toLowerCase()}`,
  ];
  const COMMANDS = ["Duplicate", "Delete⌫"];
  it.each<[string, Annotation[], string[]]>([
    [
      "a label",
      [label("t1")],
      [
        ...["Text", "Font", ...stepper("Size"), "Bold", "Italic"],
        // It is red, whatever the figure's text is.
        ...[...COLOR, "Reset color"],
        ...["Background", "Background hex", "Background transparent"],
        ...["Halo✓", "Reset this text", ...COMMANDS],
        "Settings for all text…",
      ],
    ],
    [
      "a symbol",
      [symbol("shape-square")],
      [
        ...["(shapes)", ...stepper("Size"), ...stepper("Rotation")],
        ...["Filled", "Outlined", "Reset fill"],
        ...["Solid", "Dashed", "Dotted", ...stepper("Stroke width")],
        ...[...COLOR, "Reset color"],
        ...["Halo✓", "Reset this symbol", ...COMMANDS],
        "Settings for all symbols…",
      ],
    ],
    [
      "a scale bar and a label",
      [bar("b1"), label("t1")],
      [...COLOR, "Duplicate", "Delete all⌫"],
    ],
    ["scale bars", [bar("b1"), bar("b2")], ["Delete all⌫"]],
  ])("shows what applies to %s, in the design's order", (_, start, names) => {
    open(...start);
    expect(controls()).toEqual(names);
  });

  it("an edit of the words is one step, however long it takes", () => {
    vi.useFakeTimers();
    open(label("t1"));
    for (const text of ["c", "ce", "cell"]) {
      type(text);
      act(() => {
        vi.advanceTimersByTime(1000);
      });
    }
    fireEvent.click(button("Bold"));
    expect(shown()).toMatchObject({ text: "cell", style: { bold: true } });
    undo();
    expect(shown()).toEqual({ ...label("t1"), text: "cell" });
    undo();
    expect(shown()).toMatchObject({ text: "hello" });
  });

  it("keeps a label without words while its window is open", () => {
    open(label("t1"));
    type("");
    expect(shown()).toMatchObject({ id: "t1", text: "" });
  });

  it("each click on a label's control is a step", () => {
    open(label("t1"));
    fireEvent.click(button("Italic"));
    fireEvent.click(button("Increase size"));
    fireEvent.click(control("Halo"));
    const color = "#ff0000";
    // The figure's text is regular, 12 pt and has a halo.
    expect(shown().style).toEqual({
      color,
      italic: true,
      sizePt: 13,
      halo: false,
    });
    undo();
    expect(shown().style).toEqual({ color, italic: true, sizePt: 13 });
    undo();
    expect(shown().style).toEqual({ color, italic: true });
    undo();
    expect(shown().style).toEqual({ color });
  });

  const field = (name: string) => inMenu(`input[aria-label="${name}"]`);
  const enter = (name: string, value: string) =>
    fireEvent.input(field(name), { target: { value } });
  const reset = (name: string) => screen.queryByRole("button", { name });

  it("shows whole numbers for a symbol that grew and turned with its picture", () => {
    open({
      ...symbol("shape-square"),
      sizePx: 29.743589743,
      rotationDeg: 330.2,
    });
    expect(field("Size").value).toBe("30");
    expect(field("Rotation").value).toBe("330");
  });

  it("turns a symbol, and gives it another shape in a step of its own", () => {
    open(symbol("shape-square"));
    enter("Rotation", "4");
    enter("Rotation", "45");
    // The one that is pressed: no step.
    fireEvent.click(button("Square"));
    fireEvent.click(button("Star"));
    expect(shown()).toMatchObject({ symbolId: "shape-star", rotationDeg: 45 });
    expect(button("Star").getAttribute("aria-pressed")).toBe("true");
    undo();
    expect(shown()).toMatchObject({
      symbolId: "shape-square",
      rotationDeg: 45,
    });
    undo();
    expect(shown()).toEqual(symbol("shape-square"));
    enter("Rotation", "999");
    expect(shown()).toMatchObject({ rotationDeg: 720 });
    enter("Rotation", "-999");
    expect(shown()).toMatchObject({ rotationDeg: -360 });
  });

  it("the shapes are shown in the symbol's look", () => {
    open(symbol("shape-square"));
    const drawn = () => button("Star").querySelector("path")!;
    expect(drawn().getAttribute("stroke")).toBe("#0000ff");
    fireEvent.click(screen.getByRole("button", { name: "Filled" }));
    expect(drawn().getAttribute("fill")).toBe("#0000ff");
  });

  it("the arrow keys go to the shape above and below", () => {
    open(symbol("shape-square"));
    act(() => button("Square").focus());
    fireEvent.keyDown(button("Square"), { key: "ArrowDown" });
    // Six in a line.
    expect(document.activeElement).toBe(button("Asterisk"));
    fireEvent.keyDown(button("Asterisk"), { key: "ArrowUp" });
    expect(document.activeElement).toBe(button("Square"));
  });

  it("a change is for this element alone, and Reset lets it follow again", () => {
    renderMenu({
      target: { kind: "text", annotationId: "t1" },
      start: {
        ...initialFigureState(),
        annotations: [figures.label("t1", 0, 0), figures.label("t2", 0, 50)],
      },
      onState: (now) => ({ annotations } = now),
    });
    expect(isGray(item("Reset this text"))).toBe(true);
    expect(reset("Reset background")).toBeNull();
    enter("Background hex", "#00aa00");
    fireEvent.click(control("Halo"));
    expect(annotations.map((a) => a.style)).toEqual([
      { bgColor: "#00aa00", halo: false },
      undefined,
    ]);
    fireEvent.click(reset("Reset background")!);
    expect(field("Background hex").value).toBe("#FFFFFF00");
    expect(reset("Reset background")).toBeNull();
    expect(shown().style).toEqual({ halo: false });
  });

  it("'none' and 'no halo' can be a label's own against the figure's", () => {
    const blank = initialFigureState();
    const { text } = blank.globalStyle;
    renderMenu({
      target: { kind: "text", annotationId: "t1" },
      start: {
        ...blank,
        globalStyle: {
          ...blank.globalStyle,
          text: { ...text, bgColor: "#00aa00", halo: true },
        },
        annotations: [figures.label("t1", 0, 0)],
      },
      onState: (now) => ({ annotations } = now),
    });
    expect(field("Background hex").value).toBe("#00aa00");
    fireEvent.click(button("Background transparent"));
    fireEvent.click(control("Halo"));
    expect(shown().style).toEqual({ bgColor: "#FFFFFF00", halo: false });
    fireEvent.click(reset("Reset halo")!);
    fireEvent.click(reset("Reset background")!);
    expect(shown().style).toBeUndefined();
  });

  it("Reset this symbol keeps its shape, size and rotation", () => {
    const turned = { ...symbol("shape-star"), rotationDeg: 30 };
    open(turned);
    fireEvent.click(item("Reset this symbol"));
    const { style: _own, ...kept } = turned;
    expect(shown()).toEqual(kept);
    expect(isGray(item("Reset this symbol"))).toBe(true);
  });

  it("restyles a symbol", () => {
    open(symbol("shape-square"));
    fireEvent.click(screen.getByRole("button", { name: "Filled" }));
    // Already filled: no step.
    fireEvent.click(screen.getByRole("button", { name: "Filled" }));
    fireEvent.click(button("Increase size"));
    // As a press on it does.
    act(() => color().focus());
    pick("#00aa00");
    pick("#00bb00");
    fireEvent.change(color());
    expect(shown()).toMatchObject({
      sizePx: 44,
      style: { fillMode: "filled", color: "#00bb00" },
    });
    undo();
    expect(shown()).toMatchObject({ sizePx: 44, style: { color: "#0000ff" } });
    undo();
    expect(shown()).toMatchObject({
      sizePx: 40,
      style: { fillMode: "filled" },
    });
    undo();
    expect(shown()).toMatchObject({ style: { fillMode: "outlined" } });
  });

  it("colors the text and symbols of several in one step", () => {
    open(bar("b1"), label("t1"), symbol("shape-square"));
    expect(color().className).toContain("is-mixed");
    pick("#00aa00");
    pick("#00bb00");
    fireEvent.change(color());
    expect(annotations).toEqual([
      bar("b1"),
      { ...label("t1"), style: { color: "#00bb00" } },
      {
        ...symbol("shape-square"),
        style: { color: "#00bb00", fillMode: "outlined" },
      },
    ]);
    undo();
    expect(shown(1)).toMatchObject({ style: { color: "#ff0000" } });
    expect(shown(2)).toMatchObject({ style: { color: "#0000ff" } });
  });
});

describe("Duplicate and Delete in the app", () => {
  const BLANK = initialFigureState();
  // 800 × 600, shown at its own size at (0, 0); "t3" is on the panel at the
  // top right.
  const STATE: FigureState = {
    ...BLANK,
    annotations: [
      label("t1", 100),
      label("t2", 200),
      { ...label("t3"), x: 600, panelId: BLANK.panels[1]!.id },
    ],
  };

  stubBrowser();
  beforeEach(() => openInApp(STATE));

  const hit = (id: string) => screen.getByTestId(`anno-hit-${id}`);
  const ids = (prefix: string) =>
    screen
      .queryAllByTestId(new RegExp(`^${prefix}-(?!letter)`))
      .map((el) => el.dataset.testid!.slice(prefix.length + 1));
  const labels = () => ids("anno-hit");
  const selected = () => ids("anno-selection-chrome");
  const press = (key: string, shiftKey = false) =>
    fireEvent.keyDown(window, { key, shiftKey, metaKey: key === "z" });

  function select(...labelIds: string[]): void {
    labelIds.forEach((id, i) => {
      fireEvent.pointerDown(hit(id), { shiftKey: i > 0 });
      fireEvent.pointerUp(hit(id));
    });
  }
  const openMenu = (id: string) => openMenuOf(`anno-hit-${id}`);

  it("Duplicate copies the label as just typed, and selects the copy", () => {
    openMenu("t1");
    type("cell");
    fireEvent.click(item("Duplicate"));
    expect(menu()).toBeNull();
    const [copy] = selected() as [string];
    expect(labels()).toEqual(["t1", "t2", "t3", copy]);
    expect(hit(copy).style).toMatchObject({ left: "112px", top: "112px" });
    openMenu(copy);
    expect(words().value).toBe("cell");
    press("z");
    expect(labels()).toEqual(["t1", "t2", "t3"]);
    openMenu("t1");
    expect(words().value).toBe("cell");
    press("z");
    expect(words().value).toBe("hello");
  });

  it("Duplicate leaves out a label on a hidden panel", () => {
    const panel = screen.getByTestId("panel-0-1");
    chooseForPanel(panel, "Hide panel");
    press("z");
    select("t1", "t3");
    press("z", true);
    expect(labels()).toEqual(["t1", "t2"]);
    openMenu("t1");
    fireEvent.click(item("Duplicate"));
    const [copy] = selected();
    chooseForPanel(panel, "Show panel");
    expect(labels()).toEqual(["t1", "t2", "t3", copy]);
  });

  it("Delete all removes them in one step, apart from their color", () => {
    select("t1", "t2");
    openMenu("t2");
    pick("#00bb00");
    fireEvent.click(item("Delete all"));
    expect(menu()).toBeNull();
    expect(labels()).toEqual(["t3"]);
    press("z");
    expect(labels()).toEqual(["t1", "t2", "t3"]);
    expect(selected()).toEqual([]);
    openMenu("t1");
    expect(color().value).toBe("#00bb00");
  });

  it("Delete removes the label the menu is about", () => {
    select("t2");
    openMenu("t1");
    fireEvent.click(item("Delete"));
    expect(labels()).toEqual(["t2", "t3"]);
    expect(selected()).toEqual([]);
  });
});
