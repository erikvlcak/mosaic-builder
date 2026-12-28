// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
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
import type { OwnTextStyle } from "../../src/renderer/model/own-style";
import { DEFAULT_TRANSFORM, type Panel } from "../../src/renderer/model/panels";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import { openInApp, stubBrowser } from "../helpers/app";
import * as figures from "../helpers/figures";
import {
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

const BLANK = initialFigureState();
const [A, B, C, D] = BLANK.panels as [Panel, Panel, Panel, Panel];
const LETTER_A = `letter:${A.id}`;
const LETTER_B = `letter:${B.id}`;

const text = (id: string, style?: OwnTextStyle, y = 100): TextAnnotation => ({
  ...figures.label(id, 100, y),
  ...(style !== undefined ? { style } : {}),
});
const symbol = (
  id: string,
  more: Partial<SymbolAnnotation> = {},
): SymbolAnnotation => ({
  id,
  kind: "symbol",
  z: 1,
  symbolId: "shape-square",
  x: 600,
  y: 100,
  sizePx: 40,
  rotationDeg: 0,
  ...more,
});
const bar = (
  id: string,
  more: Partial<ScaleBarAnnotation> = {},
): ScaleBarAnnotation => ({
  id,
  kind: "scalebar",
  z: 10,
  panelId: A.id,
  lengthValue: 50,
  lengthUnit: "um",
  ...more,
});
const IMAGE: ImagePoolItem = {
  ...figures.image("img1"),
  calibration: { unit: "um", pixelsPerUnit: 2, source: "manual" },
};
/** Panel A shows an image with a scale, and panel B one without. */
const WITH_IMAGES: FigureState = {
  ...BLANK,
  pool: [IMAGE, figures.image("img2")],
  panels: [
    { ...A, imageId: "img1", transform: DEFAULT_TRANSFORM },
    { ...B, imageId: "img2", transform: DEFAULT_TRANSFORM },
    C,
    D,
  ],
};

let state: FigureState;
function open(ids: string[], annotations: Annotation[], start = WITH_IMAGES) {
  renderMenu({
    target: { kind: "annotations", annotationIds: ids },
    start: { ...start, annotations },
    onState: (now) => (state = now),
  });
}
const openAll = (...annotations: Annotation[]) =>
  open(
    annotations.map(({ id }) => id),
    annotations,
  );

const undo = () => fireEvent.click(screen.getByText("Undo"));
const field = (name: string) =>
  menu()!.querySelector<HTMLInputElement>(
    `input[aria-label="${name}"], select[aria-label="${name}"]`,
  )!;
const shown = (name: string) => [field(name).value, field(name).placeholder];
const type = (name: string, value: string) => {
  act(() => field(name).focus());
  fireEvent.input(field(name), { target: { value } });
};
const leave = () => act(() => control("Halo").focus());
const pressed = (name: string) => control(name).getAttribute("aria-pressed");

/** The names of the window's controls, with those of the shapes as one. */
const controls = () => {
  const grid = menu()!.querySelector("[data-testid=symbol-grid]");
  return Array.from(
    menu()!.querySelectorAll(
      "button, input, select, textarea, [role=separator], [data-testid=symbol-grid]",
    ),
  )
    .filter((el) => el === grid || !grid?.contains(el))
    .map((el) => {
      if (el === grid) return "(shapes)";
      if (el.getAttribute("role") === "separator") return "—";
      return el.getAttribute("aria-label") ?? el.textContent;
    });
};

describe("what the window of several has", () => {
  const stepper = (name: string) => [
    `Decrease ${name.toLowerCase()}`,
    name,
    `Increase ${name.toLowerCase()}`,
  ];
  const COLOR = ["Color", "Color hex"];
  const WORDS = [
    ...["Font", ...stepper("Size"), ...stepper("Size scale (%)")],
    ...["Bold", "Italic", ...COLOR],
    ...["Background", "Background hex", "Background transparent", "Halo✓"],
  ];
  const CORNERS = ["Top-left", "Top-right", "Bottom-left", "Bottom-right"];
  const COMMANDS = ["—", "Duplicate", "Delete all⌫"];
  const TEXTS = [text("t1"), text("t2")];
  const BARS = [bar("b1"), bar("b2")];

  it.each<[string, string[], Annotation[], string[]]>([
    [
      "texts",
      ["t1", "t2"],
      TEXTS,
      [
        ...[...WORDS, "Reset these texts", ...COMMANDS],
        ...["—", "Select all text", "Settings for all text…"],
      ],
    ],
    [
      "letters",
      [LETTER_A, LETTER_B],
      [],
      [
        ...[...WORDS, ...CORNERS, "Reset these letters", ...COMMANDS],
        ...["—", "Select all letters", "Settings for all letters…"],
      ],
    ],
    [
      "symbols",
      ["s1", "s2"],
      [symbol("s1"), symbol("s2")],
      [
        ...["(shapes)", ...stepper("Size"), ...stepper("Size scale (%)")],
        ...[...stepper("Rotation"), "Filled", "Outlined"],
        ...["Solid", "Dashed", "Dotted", ...stepper("Stroke width")],
        ...[...COLOR, "Halo✓", "Reset these symbols", ...COMMANDS],
        ...["—", "Select all symbols", "Settings for all symbols…"],
      ],
    ],
    [
      "scale bars",
      ["b1", "b2"],
      BARS,
      [
        ...["Length", "Unit", "Font", ...stepper("Label size")],
        ...[...stepper("Thickness"), ...COLOR, "Halo✓", ...CORNERS],
        ...["Show label✓", "Reset these scale bars", "—", "Delete all⌫"],
        ...["—", "Select all scale bars", "Settings for all scale bars…"],
      ],
    ],
    [
      "all kinds",
      [LETTER_A, "t1", "s1", "b1"],
      [text("t1"), symbol("s1"), bar("b1")],
      [
        ...[...COLOR, "Halo✓", ...stepper("Size scale (%)")],
        ...["Reset these annotations", ...COMMANDS],
      ],
    ],
    [
      "a letter and a scale bar",
      [LETTER_A, "b1"],
      [bar("b1")],
      [
        ...[...COLOR, "Halo✓", ...stepper("Size scale (%)")],
        ...["Reset these annotations", ...COMMANDS],
      ],
    ],
  ])("%s", (_, ids, annotations, names) => {
    open(ids, annotations);
    expect(controls()).toEqual(names);
  });
});

describe("several of one kind", () => {
  it("two texts of different sizes get the same one, and keep their words", () => {
    openAll(text("t1", { sizePt: 12 }), {
      ...text("t2", { sizePt: 20 }),
      text: "bye",
    });
    expect(shown("Size")).toEqual(["", "Mixed"]);
    type("Size", "14");
    expect(state.annotations).toMatchObject([
      { text: "hello", style: { sizePt: 14 } },
      { text: "bye", style: { sizePt: 14 } },
    ]);
  });

  it("symbols: Mixed shape, size and rotation, and one value for all", () => {
    openAll(
      symbol("s1"),
      symbol("s2", { symbolId: "shape-star", sizePx: 60, rotationDeg: 45 }),
    );
    const shapes = () => screen.getByRole("group", { name: "Symbol" });
    const isMixed = () =>
      screen.queryByRole("group", { name: "Symbol", description: "Mixed" });
    expect(isMixed()).not.toBeNull();
    expect(shapes().querySelector("[aria-pressed=true]")).toBeNull();
    expect(shown("Size")).toEqual(["", "Mixed"]);
    expect(shown("Rotation")).toEqual(["", "Mixed"]);

    type("Size", "50");
    type("Rotation", "9");
    type("Rotation", "90");
    fireEvent.click(control("Circle"));
    const same = { symbolId: "shape-circle", sizePx: 50, rotationDeg: 90 };
    expect(state.annotations).toEqual([symbol("s1", same), symbol("s2", same)]);
    expect(isMixed()).toBeNull();
    expect(pressed("Circle")).toBe("true");
    undo();
    expect(state.annotations).toMatchObject([
      { symbolId: "shape-square", rotationDeg: 90 },
      { symbolId: "shape-star", rotationDeg: 90 },
    ]);
    undo();
    expect(state.annotations).toMatchObject([
      { sizePx: 50, rotationDeg: 0 },
      { sizePx: 50, rotationDeg: 45 },
    ]);
  });

  it("symbols whose windows show the same size aren't Mixed", () => {
    openAll(symbol("s1", { sizePx: 29.7 }), symbol("s2", { sizePx: 30.2 }));
    expect(field("Size").value).toBe("30");
  });

  it("scale bars: a common length, and a unit that keeps each one's length", () => {
    openAll(bar("b1"), bar("b2", { lengthValue: 100 }));
    expect(shown("Length")).toEqual(["", "Mixed"]);
    expect(field("Unit").value).toBe("um");
    fireEvent.change(field("Unit"), { target: { value: "mm" } });
    expect(state.annotations).toMatchObject([
      { lengthValue: 0.05, lengthUnit: "mm" },
      { lengthValue: 0.1, lengthUnit: "mm" },
    ]);
    type("Length", "2");
    expect(state.annotations).toMatchObject([
      { lengthValue: 2 },
      { lengthValue: 2 },
    ]);
    undo();
    undo();
    expect(state.annotations).toEqual([
      bar("b1"),
      bar("b2", { lengthValue: 100 }),
    ]);
  });

  it("scale bars are offered only the units that all of them can have", () => {
    openAll(bar("b1"), bar("b2", { panelId: B.id, lengthUnit: "px" }));
    const unit = field("Unit") as unknown as HTMLSelectElement;
    expect(unit.selectedOptions[0]!.text).toBe("Mixed");
    expect(
      Array.from(unit.options)
        .filter(({ disabled }) => !disabled)
        .map((option) => option.text),
    ).toEqual(["px"]);
    fireEvent.change(unit, { target: { value: "px" } });
    expect(state.annotations).toMatchObject([
      { lengthUnit: "px" },
      { lengthUnit: "px" },
    ]);
  });

  it("Reset these texts clears all their own styles, and then is gray", () => {
    openAll(text("t1", { color: "#ff0000" }), text("t2"));
    fireEvent.click(item("Reset these texts"));
    expect(state.annotations).toEqual([text("t1"), text("t2")]);
    expect(isGray(item("Reset these texts"))).toBe(true);
  });
});

describe("different kinds", () => {
  const ids = [LETTER_A, "t1", "s1", "b1"];
  const mixed = [text("t1", { halo: false }), symbol("s1"), bar("b1")];

  it("all of them take the color and the halo, a step each", () => {
    open(ids, mixed);
    expect(field("Color hex").placeholder).toBe("Mixed");
    type("Color", "#00aa00");
    type("Color", "#00bb00");
    // Mixed, so it is turned on for all.
    fireEvent.click(control("Halo"));
    const style = { color: "#00bb00", halo: true };
    expect(state.letterOverrides).toEqual({ [A.id]: { style } });
    expect(state.annotations.map((a) => a.style)).toEqual([
      style,
      style,
      style,
    ]);
    undo();
    const [label, ...others] = state.annotations;
    expect(label!.style).toEqual({ color: "#00bb00", halo: false });
    expect(others.map((a) => a.style)).toEqual([
      { color: "#00bb00" },
      { color: "#00bb00" },
    ]);
    undo();
    expect(state.letterOverrides).toEqual({});
    expect(state.annotations).toEqual(mixed);
  });

  it("the size scale skips a scale bar", () => {
    open(ids, mixed);
    const { sizePt } = BLANK.globalStyle.letters;
    type("Size scale (%)", "200");
    expect(state.letterOverrides[A.id]).toEqual({
      style: { sizePt: sizePt * 2 },
    });
    expect(state.annotations).toMatchObject([
      { style: { sizePt: 24 } },
      { sizePx: 80 },
      bar("b1"),
    ]);
  });
});

describe("Size scale (%)", () => {
  const NAME = "Size scale (%)";
  const scale = (value: string) => type(NAME, value);
  const sizes = () =>
    state.annotations.map((a) => {
      if (a.kind === "symbol") return a.sizePx;
      return a.kind === "text" ? a.style?.sizePt : null;
    });

  it("keeps to the limits of each kind, and 100 brings all back", () => {
    openAll(
      text("t1", { sizePt: 144 }),
      text("t2", { sizePt: 12 }),
      symbol("s1", { sizePx: 1000.5 }),
    );
    expect(field(NAME).value).toBe("100");
    scale("400");
    expect(sizes()).toEqual([144, 48, 2000]);
    scale("10");
    expect(sizes()).toEqual([14, 4, 100]);
    scale("100");
    expect(sizes()).toEqual([144, 12, 1000.5]);
  });

  it("a visit is one step, and Undo shows 100 again", () => {
    openAll(text("t1", { sizePt: 12 }), text("t2", { sizePt: 20 }));
    scale("50");
    scale("200");
    leave();
    expect(field(NAME).value).toBe("200");
    undo();
    expect(sizes()).toEqual([12, 20]);
    expect(field(NAME).value).toBe("100");
    scale("50");
    expect(sizes()).toEqual([6, 10]);
  });

  it("a run of + is one step, of the sizes at 100", () => {
    openAll(text("t1", { sizePt: 20 }), text("t2", { sizePt: 40 }));
    for (let i = 0; i < 3; i++) {
      fireEvent.click(control(`Increase ${NAME.toLowerCase()}`));
    }
    expect(field(NAME).value).toBe("115");
    expect(sizes()).toEqual([23, 46]);
    undo();
    expect(sizes()).toEqual([20, 40]);
  });

  it("back at 100, what followed the figure follows it again", () => {
    openAll(text("t1"), text("t2", { sizePt: 20 }));
    scale("50");
    expect(sizes()).toEqual([6, 10]);
    scale("100");
    expect(state.annotations).toEqual([text("t1"), text("t2", { sizePt: 20 })]);
  });

  it("starts anew when Size changes them, and goes by the new sizes", () => {
    openAll(text("t1", { sizePt: 12 }), text("t2", { sizePt: 20 }));
    scale("200");
    type("Size", "30");
    expect(field(NAME).value).toBe("100");
    scale("50");
    expect(sizes()).toEqual([15, 15]);
  });

  it("keeps the proportions of several letters", () => {
    open([LETTER_A, LETTER_B], [], {
      ...BLANK,
      letterOverrides: {
        [A.id]: { text: "x", style: { sizePt: 10 } },
        [B.id]: { style: { sizePt: 20 } },
      },
    });
    scale("150");
    expect(state.letterOverrides).toEqual({
      [A.id]: { text: "x", style: { sizePt: 15 } },
      [B.id]: { style: { sizePt: 30 } },
    });
  });
});

describe("in the app", () => {
  stubBrowser();
  const STATE: FigureState = {
    ...WITH_IMAGES,
    // "gone" is cropped away.
    panels: WITH_IMAGES.panels.map((p) =>
      p.id === A.id
        ? {
            ...p,
            transform: {
              ...DEFAULT_TRANSFORM,
              crop: { x: 0, y: 0, w: 0.5, h: 1 },
            },
          }
        : p,
    ),
    annotations: [
      text("t1", undefined, 380),
      text("t2", undefined, 420),
      { ...symbol("s1"), x: 500, y: 450 },
      { ...symbol("s2"), x: 600, y: 450 },
      {
        ...symbol("gone"),
        panelId: A.id,
        imageId: "img1",
        anchor: { imgU: 0.9, imgV: 0.5 },
      },
      bar("b1"),
    ],
  };
  beforeEach(() => openInApp(STATE));

  const hit = (id: string) => screen.getByTestId(`anno-hit-${id}`);
  const ids = (prefix: string) =>
    screen
      .queryAllByTestId(new RegExp(`^${prefix}-`))
      .map((el) => el.dataset.testid!.slice(prefix.length + 1))
      .sort();
  const selected = () => ids("anno-selection-chrome");
  const labels = () => ids("anno-hit").filter((id) => !id.startsWith("letter"));
  const LETTERS = [A, B, C, D].map(({ id }) => `letter:${id}`).sort();
  function select(...labelIds: string[]): void {
    labelIds.forEach((id, i) => {
      fireEvent.pointerDown(hit(id), { shiftKey: i > 0 });
      fireEvent.pointerUp(hit(id));
    });
  }
  const openMenu = (id: string) => openMenuOf(`anno-hit-${id}`);
  const press = (key: string, more = {}) =>
    fireEvent.keyDown(window, { key, ...more });

  it("a new color goes to a letter, a text and a symbol, which stay selected", () => {
    const three = [LETTER_A, "s1", "t1"].sort();
    select(...three);
    openMenu(LETTER_A);
    type("Color", "#00aa00");
    expect(selected()).toEqual(three);
    press("Escape");
    for (const id of three) {
      openMenu(id);
      expect(field("Color").value).toBe("#00aa00");
      fireEvent.keyDown(menu()!, { key: "Escape" });
    }
  });

  it("Duplicate and Delete all skip a letter", () => {
    select(LETTER_A, "t1");
    openMenu(LETTER_A);
    fireEvent.click(item("Duplicate"));
    const [copy, ...others] = selected();
    expect(others).toEqual([]);
    expect(labels()).toEqual(["b1", "s1", "s2", "t1", "t2", copy].sort());
    select(LETTER_A, "t1", copy!);
    openMenu("t1");
    fireEvent.click(item("Delete all"));
    expect(labels()).toEqual(["b1", "s1", "s2", "t2"]);
    expect(ids("anno-hit")).toContain(LETTER_A);
  });

  it("neither is there for letters alone, nor Duplicate for a scale bar", () => {
    select(LETTER_A, LETTER_B);
    openMenu(LETTER_B);
    for (const name of ["Duplicate", "Delete all"]) {
      expect(isGray(item(name))).toBe(true);
      fireEvent.click(item(name));
    }
    expect(selected()).toEqual([LETTER_A, LETTER_B].sort());
    fireEvent.keyDown(menu()!, { key: "Escape" });
    select(LETTER_A, "b1");
    openMenu("b1");
    expect(isGray(item("Duplicate"))).toBe(true);
    expect(isGray(item("Delete all"))).toBe(false);
  });

  it.each([
    [LETTER_A, "Select all letters", LETTERS],
    ["t2", "Select all text", ["t1", "t2"]],
    // Not the one that is cropped away.
    ["s1", "Select all symbols", ["s1", "s2"]],
  ])("in the window of %s: %s", (id, name, all) => {
    openMenu(id);
    fireEvent.click(item(name));
    expect(menu()).toBeNull();
    expect(selected()).toEqual(all);
    openMenu(id);
    expect(selected()).toEqual(all);
    expect(isGray(item(name))).toBe(true);
  });

  it("Select all is gray for the only scale bar", () => {
    openMenu("b1");
    expect(isGray(item("Select all scale bars"))).toBe(true);
  });

  it("the keys of the figure skip the letters of a selection", () => {
    const place = (id: string) => [hit(id).style.left, hit(id).style.top];
    select(LETTER_A, "t1");
    const [letter, label] = [place(LETTER_A), place("t1")];
    press("ArrowRight");
    expect(place(LETTER_A)).toEqual(letter);
    expect(place("t1")).not.toEqual(label);
    press("Delete");
    expect(labels()).toEqual(["b1", "s1", "s2", "t2"]);
    expect(ids("anno-hit")).toContain(LETTER_A);
  });
});
