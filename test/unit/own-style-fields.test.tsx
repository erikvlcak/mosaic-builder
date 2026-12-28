// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ContextMenu } from "../../src/renderer/components/ContextMenu/ContextMenu";
import {
  FIELDS_OF,
  OwnStyleFields,
  styledElements,
  type OwnStyleField,
} from "../../src/renderer/components/ContextMenu/OwnStyleFields";
import type {
  Annotation,
  SymbolAnnotation,
} from "../../src/renderer/model/annotations";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import type {
  OwnScaleBarStyle,
  OwnSymbolStyle,
  OwnTextStyle,
} from "../../src/renderer/model/own-style";
import { useHistoryReducer } from "../../src/renderer/state/use-history-reducer";
import * as figures from "../helpers/figures";
import { isGray } from "../helpers/menus";

const BLANK = initialFigureState();
const [A, B] = BLANK.panels.map(({ id }) => id) as [string, string];

const text = (id: string, style?: OwnTextStyle): Annotation => ({
  ...figures.label(id, 0, 0),
  ...(style !== undefined ? { style } : {}),
});
const symbol = (
  id: string,
  symbolId: string,
  style?: OwnSymbolStyle,
): SymbolAnnotation => ({
  id,
  kind: "symbol",
  z: 1,
  symbolId,
  x: 0,
  y: 0,
  sizePx: 40,
  rotationDeg: 0,
  ...(style !== undefined ? { style } : {}),
});
const bar = (id: string, style?: OwnScaleBarStyle): Annotation => ({
  id,
  kind: "scalebar",
  z: 1,
  panelId: A,
  lengthValue: 10,
  lengthUnit: "px",
  ...(style !== undefined ? { style } : {}),
});

let state: FigureState;

function Page({
  start,
  ids,
  fields,
}: {
  start: FigureState;
  ids: string[];
  fields: readonly OwnStyleField[];
}): JSX.Element {
  const [now, dispatch, history] = useHistoryReducer(start);
  state = now;
  return (
    <>
      <button onClick={history.undo}>Undo</button>
      <ContextMenu
        x={0}
        y={0}
        label="Annotations"
        hasFields
        onClose={() => {}}
        onSettle={history.commit}
      >
        <OwnStyleFields
          elements={styledElements(now, ids)}
          fields={fields}
          dispatch={dispatch}
        />
      </ContextMenu>
    </>
  );
}

function show(...annotations: Annotation[]): void {
  render(
    <Page
      start={{ ...BLANK, annotations }}
      ids={annotations.map(({ id }) => id)}
      fields={FIELDS_OF[annotations[0]!.kind]}
    />,
  );
}
function showLetters(letterOverrides: FigureState["letterOverrides"]): void {
  render(
    <Page
      start={{ ...BLANK, letterOverrides }}
      ids={[`letter:${A}`, `letter:${B}`]}
      fields={FIELDS_OF.letter}
    />,
  );
}

const styles = () => state.annotations.map((a) => a.style);
const undo = () => fireEvent.click(screen.getByText("Undo"));
const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) => fireEvent.click(button(name));
const pressed = (name: string) => button(name).getAttribute("aria-pressed");
const check = (name: string) => screen.getByRole("checkbox", { name });
const field = (name: string) =>
  screen.getByLabelText<HTMLInputElement>(name, { selector: "input,select" });
const enter = (name: string, value: string) =>
  fireEvent.input(field(name), { target: { value } });
const choose = (name: string, value: string) =>
  fireEvent.change(field(name), { target: { value } });
const resets = () =>
  screen
    .queryAllByRole("button", { name: /^Reset/ })
    .map((el) => el.getAttribute("aria-label"));
const shownInList = (name: string) =>
  (field(name) as unknown as HTMLSelectElement).selectedOptions[0]!.text;

/** Those that say it to the eye and to a screen reader. */
const mixedGroups = () =>
  screen
    .queryAllByRole("group", { description: "Mixed" })
    .filter((el) => el.closest(".own-row")?.textContent?.includes("Mixed"))
    .map((el) => el.getAttribute("aria-label"));
const boldRow = () => button("Bold").closest(".own-row")!.textContent;

describe("what several of a kind have in common", () => {
  it("two texts: a value that both have, and Mixed where they differ", () => {
    show(
      text("t1", { font: "Georgia, serif", sizePt: 20, bold: true }),
      text("t2", { color: "#ff0000", bgColor: "#00ff00", halo: false }),
    );
    expect(shownInList("Font")).toBe("Mixed");
    expect(field("Size").value).toBe("");
    expect(field("Size").placeholder).toBe("Mixed");
    expect(isGray(button("Decrease size"))).toBe(true);
    expect(isGray(button("Increase size"))).toBe(true);
    expect(pressed("Bold")).toBe("mixed");
    expect(pressed("Italic")).toBe("false");
    expect(boldRow()).toContain("Mixed");
    expect(field("Color hex").placeholder).toBe("Mixed");
    expect(field("Background hex").placeholder).toBe("Mixed");
    expect(pressed("Background transparent")).toBe("false");
    expect(check("Halo").getAttribute("aria-checked")).toBe("mixed");
    expect(check("Halo").textContent).toContain("Mixed");
  });

  it("the same color in capitals isn't Mixed", () => {
    show(text("t1", { color: "#ff00aa" }), text("t2", { color: "#FF00AA" }));
    expect(field("Color hex").value).toBe("#ff00aa");
  });

  it("two scale bars that differ", () => {
    show(
      bar("b1", { corner: "tl", sizePt: 20, thicknessPx: 9 }),
      bar("b2", { showLabel: false }),
    );
    expect(field("Label size").placeholder).toBe("Mixed");
    expect(field("Thickness").placeholder).toBe("Mixed");
    expect(check("Show label").getAttribute("aria-checked")).toBe("mixed");
    const corner = screen.getByRole("group", { name: "Corner" });
    expect(mixedGroups()).toEqual(["Corner"]);
    expect(corner.querySelector("[aria-pressed=true]")).toBeNull();
    press("Top-left");
    expect(mixedGroups()).toEqual([]);
  });

  it("two symbols that differ", () => {
    show(
      symbol("s1", "shape-circle", { fillMode: "outlined" }),
      symbol("s2", "shape-square", {
        strokeStyle: "dashed",
        strokeWidthPx: 5,
      }),
    );
    expect(mixedGroups()).toEqual(["Fill", "Stroke style"]);
    expect([pressed("Filled"), pressed("Outlined")]).toEqual([
      "false",
      "false",
    ]);
    expect(field("Stroke width").placeholder).toBe("Mixed");
    // One of them is drawn as an outline.
    expect(isGray(button("Dotted"))).toBe(false);
  });

  it("a new value goes to all of them, in one step", () => {
    show(text("t1", { sizePt: 20, italic: true }), text("t2"));
    enter("Size", "1");
    enter("Size", "15");
    expect(styles()).toEqual([{ sizePt: 15, italic: true }, { sizePt: 15 }]);
    act(() => field("Color").focus());
    undo();
    expect(styles()).toEqual([{ sizePt: 20, italic: true }, undefined]);
  });

  it("a toggle that differs is turned on for all, then off", () => {
    show(text("t1", { bold: true }), text("t2", { halo: false }));
    press("Bold");
    expect(boldRow()).not.toContain("Mixed");
    fireEvent.click(check("Halo"));
    expect(styles()).toEqual([
      { bold: true, halo: true },
      { bold: true, halo: true },
    ]);
    fireEvent.click(check("Halo"));
    expect(styles()[0]).toEqual({ bold: true, halo: false });
    undo();
    undo();
    expect(styles()).toEqual([{ bold: true }, { bold: true, halo: false }]);
  });

  it("a Reset is there when one of them has its own, and clears it for all", () => {
    show(
      text("t1", { sizePt: 20, color: "#ff0000" }),
      text("t2", { italic: true, sizePt: 30 }),
    );
    expect(resets()).toEqual([
      "Reset size",
      "Reset bold and italic",
      "Reset color",
    ]);
    press("Reset size");
    expect(styles()).toEqual([{ color: "#ff0000" }, { italic: true }]);
    expect(field("Size").value).toBe("12");
    undo();
    expect(styles()).toEqual([
      { sizePt: 20, color: "#ff0000" },
      { italic: true, sizePt: 30 },
    ]);
  });

  it("each Reset is a step", () => {
    show(text("t1", { halo: false, italic: true }));
    press("Reset halo");
    press("Reset bold and italic");
    expect(styles()).toEqual([undefined]);
    undo();
    expect(styles()).toEqual([{ italic: true }]);
  });

  it("letters keep their typed text", () => {
    showLetters({ [A]: { text: "x", style: { bold: false } } });
    expect(pressed("Bold")).toBe("mixed");
    choose("Font", "Georgia, serif");
    press("Reset bold and italic");
    const style = { font: "Georgia, serif" };
    expect(state.letterOverrides).toEqual({
      [A]: { text: "x", style },
      [B]: { style },
    });
  });
});

describe("Fill and the outline", () => {
  it("an open shape is outlined whatever the figure says", () => {
    show(symbol("s1", "arrow-line-right"));
    expect(pressed("Outlined")).toBe("true");
    expect(isGray(button("Filled"))).toBe(true);
    press("Filled");
    expect(styles()).toEqual([undefined]);
    press("Dashed");
    press("Increase stroke width");
    expect(styles()).toEqual([{ strokeStyle: "dashed", strokeWidthPx: 2.5 }]);
  });

  it("only the shapes that can be filled take part in Fill", () => {
    show(symbol("s1", "arrow-line-right"), symbol("s2", "shape-circle"));
    expect(pressed("Filled")).toBe("true");
    press("Outlined");
    expect(styles()).toEqual([undefined, { fillMode: "outlined" }]);
  });

  it("the outline of a filled shape is gray, and says what it would be", () => {
    show(symbol("s1", "shape-circle", { strokeStyle: "dotted" }));
    expect(pressed("Dotted")).toBe("true");
    for (const name of [
      "Solid",
      "Dotted",
      "Decrease stroke width",
      "Increase stroke width",
    ]) {
      expect(isGray(button(name))).toBe(true);
    }
    press("Solid");
    press("Increase stroke width");
    expect(styles()).toEqual([{ strokeStyle: "dotted" }]);
  });

  it("its width turns gray without losing the focus", () => {
    show(symbol("s1", "shape-circle"));
    press("Outlined");
    const width = field("Stroke width");
    act(() => width.focus());
    expect(width.readOnly).toBe(false);
    undo();
    expect(isGray(width)).toBe(true);
    expect(width.readOnly).toBe(true);
    expect(width.disabled).toBe(false);
    expect(document.activeElement).toBe(width);
  });
});

describe("a value that is the element's own", () => {
  it("what is shown already can be chosen without a change", () => {
    show(bar("b1"));
    const before = state;
    choose("Font", state.globalStyle.scalebar.font);
    expect(state).toBe(before);
  });

  it("the corner that a bar shows is its own once it is chosen", () => {
    show(bar("b1"));
    press("Bottom-right");
    expect(styles()).toEqual([{ corner: "br" }]);
    expect(resets()).toEqual(["Reset corner"]);
    const before = state;
    press("Bottom-right");
    expect(state).toBe(before);
  });

  it("nor does a pressed button of a symbol change anything", () => {
    show(symbol("s1", "arrow-line-right"), symbol("s2", "shape-circle"));
    const before = state;
    press("Filled");
    press("Solid");
    expect(state).toBe(before);
  });

  it("a typed value is its own, also when the figure has the same", () => {
    show(text("t1"));
    enter("Size", "13");
    enter("Size", "12");
    expect(styles()).toEqual([{ sizePt: 12 }]);
    expect(resets()).toEqual(["Reset size"]);
  });

  it("names a font that isn't in the list", () => {
    show(text("t1", { font: "Comic Sans MS" }));
    expect(shownInList("Font")).toBe("Comic Sans MS");
  });

  it("each press on None is a step, and a typed background one", () => {
    show(text("t1", { bgColor: "#00ff00" }));
    act(() => button("Background transparent").focus());
    press("Background transparent");
    expect(styles()).toEqual([{ bgColor: "#FFFFFF00" }]);
    press("Background transparent");
    expect(styles()).toEqual([{ bgColor: "#FFFFFF" }]);
    undo();
    expect(styles()).toEqual([{ bgColor: "#FFFFFF00" }]);
    act(() => field("Background hex").focus());
    // "#112" is a whole color too.
    for (const typed of ["#112", "#112233"]) enter("Background hex", typed);
    act(() => field("Color").focus());
    expect(styles()).toEqual([{ bgColor: "#112233" }]);
    undo();
    expect(styles()).toEqual([{ bgColor: "#FFFFFF00" }]);
  });

  it("keeps the limits of a scale bar's label and thickness", () => {
    show(bar("b1"));
    enter("Label size", "99");
    enter("Thickness", "99");
    expect(styles()).toEqual([{ sizePt: 48, thicknessPx: 32 }]);
    enter("Label size", "1");
    enter("Thickness", "0");
    expect(styles()).toEqual([{ sizePt: 4, thicknessPx: 1 }]);
  });

  it("keeps the limits of a text and an outline", () => {
    show(text("t1"));
    enter("Size", "999");
    expect(styles()).toEqual([{ sizePt: 144 }]);
  });

  it("an outline never gets so thin that it is gone", () => {
    show(symbol("s1", "arrow-line-right"));
    enter("Stroke width", "0");
    expect(styles()).toEqual([{ strokeWidthPx: 0.5 }]);
    enter("Stroke width", "99");
    expect(styles()).toEqual([{ strokeWidthPx: 32 }]);
  });
});

describe("the focus after a Reset", () => {
  const focused = () => document.activeElement as HTMLElement;
  function resetByKeyboard(name: string): void {
    act(() => button(name).focus());
    press(name);
  }

  beforeEach(() => {
    show(
      bar("b1", {
        font: "Georgia, serif",
        sizePt: 20,
        color: "#ff0000",
        halo: false,
        corner: "tl",
      }),
    );
  });

  it.each([
    ["Reset font", "Font"],
    ["Reset label size", "Label size"],
    ["Reset color", "Color"],
  ])("%s goes to the field %s", (reset, name) => {
    resetByKeyboard(reset);
    expect(focused()).toBe(field(name));
  });

  it("is on the check or the corner of its row", () => {
    resetByKeyboard("Reset halo");
    expect(focused()).toBe(check("Halo"));
    resetByKeyboard("Reset corner");
    expect(focused()).toBe(button("Bottom-right"));
  });

  it("stays in the window when an Undo takes the Reset away", () => {
    press("Increase thickness");
    act(() => button("Reset thickness").focus());
    undo();
    expect(focused()).toBe(field("Thickness"));
  });

  it("isn't taken from where it is by a Reset that goes elsewhere", () => {
    act(() => check("Show label").focus());
    press("Reset color");
    expect(focused()).toBe(check("Show label"));
  });
});

describe("styledElements", () => {
  it("has what an element sets itself and how it is drawn", () => {
    const start: FigureState = {
      ...BLANK,
      letterOverrides: { [B]: { text: "x", style: { corner: "br" } } },
      annotations: [symbol("s1", "arrow-line-right"), text("t1"), text("t2")],
    };
    const found = styledElements(start, ["s1", `letter:${B}`, "t2", "gone"]);
    expect(found).toMatchObject([
      {
        id: `letter:${B}`,
        kind: "letter",
        own: { corner: "br" },
        look: { corner: "br", bold: true },
      },
      {
        id: "s1",
        kind: "symbol",
        own: {},
        look: { fillMode: "outlined" },
        canFill: false,
      },
      { id: "t2", kind: "text", own: {}, look: { sizePt: 12 } },
    ]);
  });
});
