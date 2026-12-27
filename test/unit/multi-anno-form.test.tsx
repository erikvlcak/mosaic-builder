// @vitest-environment jsdom
import { useReducer } from "react";
import { describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MultiAnnoForm } from "../../src/renderer/components/Properties/MultiAnnoForm";
import { PropertiesPanel } from "../../src/renderer/components/Properties/PropertiesPanel";
import {
  figureReducer,
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { FONT_SELECT_OPTIONS } from "../../src/renderer/components/Properties/inputs/font-options";
import type {
  Annotation,
  ScaleBarAnnotation,
  TextAnnotation,
  SymbolAnnotation,
} from "../../src/renderer/model/annotations";

function textAnno(
  id: string,
  overrides?: Partial<TextAnnotation>,
): TextAnnotation {
  return {
    id,
    kind: "text",
    z: 0,
    x: 0,
    y: 0,
    text: "hi",
    font: "Arial",
    sizePt: 12,
    bold: false,
    italic: false,
    color: "#000000",
    ...overrides,
  };
}

function symbolAnno(
  id: string,
  overrides?: Partial<SymbolAnnotation>,
): SymbolAnnotation {
  return {
    id,
    kind: "symbol",
    z: 0,
    symbolId: "arrow-filled-right",
    x: 0,
    y: 0,
    sizePx: 50,
    rotationDeg: 0,
    color: "#FF0000",
    strokeWidthPx: 2,
    fillMode: "filled",
    strokeStyle: "solid",
    ...overrides,
  };
}

const COMMIT = { markDirty: vi.fn(), flush: vi.fn() };

describe("MultiAnnoForm", () => {
  it("shows N annotations and the kinds in the header summary", () => {
    render(
      <MultiAnnoForm
        selectedAnnos={[textAnno("t1"), symbolAnno("s1")]}
        dispatch={vi.fn()}
        commit={COMMIT}
        onBulkRemove={() => {}}
      />,
    );
    const summary = screen.getByTestId("multi-anno-summary");
    expect(summary.textContent).toContain("2 annotations selected");
    expect(summary.textContent).toContain("Text");
    expect(summary.textContent).toContain("Symbols");
  });

  it("Color change dispatches BULK_UPDATE_ANNOS with color", () => {
    const dispatch = vi.fn();
    render(
      <MultiAnnoForm
        selectedAnnos={[textAnno("t1"), symbolAnno("s1")]}
        dispatch={dispatch}
        commit={COMMIT}
        onBulkRemove={() => {}}
      />,
    );
    const swatch = screen.getByLabelText("Color");
    fireEvent.change(swatch, { target: { value: "#abcdef" } });
    const calls = dispatch.mock.calls.map(
      ([a]) =>
        a as { type: string; ids?: string[]; patch?: Record<string, unknown> },
    );
    const bulk = calls.find((c) => c.type === "BULK_UPDATE_ANNOS");
    expect(bulk).toBeDefined();
    expect(bulk!.ids).toEqual(["t1", "s1"]);
    expect(bulk!.patch).toMatchObject({ color: "#abcdef" });
  });

  it("Delete-all dispatches BULK_REMOVE_ANNOS and calls onBulkRemove", () => {
    const dispatch = vi.fn();
    const onBulkRemove = vi.fn();
    render(
      <MultiAnnoForm
        selectedAnnos={[textAnno("t1"), symbolAnno("s1")]}
        dispatch={dispatch}
        commit={{ markDirty: vi.fn(), flush: vi.fn() }}
        onBulkRemove={onBulkRemove}
      />,
    );
    fireEvent.click(screen.getByTestId("multi-anno-delete-all"));
    expect(
      dispatch.mock.calls.some(
        ([a]) =>
          (a as { type: string }).type === "BULK_REMOVE_ANNOS" &&
          (a as { ids: string[] }).ids.join() === "t1,s1",
      ),
    ).toBe(true);
    expect(onBulkRemove).toHaveBeenCalled();
  });

  it("Size scale dispatches one UPDATE_ANNOTATION per anno against snapshot", () => {
    const dispatch = vi.fn();
    render(
      <MultiAnnoForm
        selectedAnnos={[
          textAnno("t1", { sizePt: 10 }),
          symbolAnno("s1", { sizePx: 40 }),
        ]}
        dispatch={dispatch}
        commit={{ markDirty: vi.fn(), flush: vi.fn() }}
        onBulkRemove={() => {}}
      />,
    );
    const scale = screen.getByLabelText("Size scale (%)");
    fireEvent.change(scale, { target: { value: "200" } });
    const updates = dispatch.mock.calls
      .map(
        ([a]) =>
          a as {
            type: string;
            annotationId?: string;
            patch?: Record<string, unknown>;
          },
      )
      .filter((a) => a.type === "UPDATE_ANNOTATION");
    expect(updates).toHaveLength(2);
    const byId = new Map(updates.map((u) => [u.annotationId, u.patch]));
    expect(byId.get("t1")).toMatchObject({ sizePt: 20 });
    expect(byId.get("s1")).toMatchObject({ sizePx: 80 });
  });
});

/** The form with a figure behind it, and a way back as Undo has one. */
function live(...annotations: Annotation[]) {
  const start = { ...initialFigureState(), annotations };
  let now: FigureState = start;
  let goBack = (): void => undefined;
  function Host(): JSX.Element {
    const [state, dispatch] = useReducer(
      (s: FigureState, a: Parameters<typeof figureReducer>[1] | "undo") =>
        a === "undo" ? start : figureReducer(s, a),
      start,
    );
    now = state;
    goBack = () => dispatch("undo");
    return (
      <MultiAnnoForm
        selectedAnnos={state.annotations}
        dispatch={dispatch}
        commit={COMMIT}
        onBulkRemove={() => {}}
      />
    );
  }
  render(<Host />);
  return { sizes: () => now.annotations.map(sizeOf), undo: () => act(goBack) };
}

function sizeOf(a: Annotation): number | null {
  if (a.kind === "text") return a.sizePt;
  return a.kind === "symbol" ? a.sizePx : null;
}

const scale = () => screen.getByLabelText<HTMLInputElement>("Size scale (%)");
const typeScale = (value: string) =>
  fireEvent.change(scale(), { target: { value } });

describe("the size of several labels", () => {
  it("keeps to the limits of their own forms, and 100 % brings all back", () => {
    const { sizes } = live(
      textAnno("t1", { sizePt: 144 }),
      textAnno("t2", { sizePt: 12 }),
      symbolAnno("s1", { sizePx: 1000.5 }),
    );
    typeScale("400");
    expect(sizes()).toEqual([144, 48, 2000]);
    typeScale("10");
    expect(sizes()).toEqual([14, 4, 100]);
    typeScale("100");
    expect(sizes()).toEqual([144, 12, 1000.5]);
  });

  it("shows 100 % again after an Undo", () => {
    const { sizes, undo } = live(textAnno("t1"), textAnno("t2"));
    typeScale("200");
    fireEvent.blur(scale());
    expect(scale().value).toBe("200");
    undo();
    expect(scale().value).toBe("100");
    typeScale("50");
    expect(sizes()).toEqual([6, 6]);
  });

  it("isn't offered for scale bars, nor is a color", () => {
    const bar = (id: string): ScaleBarAnnotation => ({
      id,
      kind: "scalebar",
      z: 1,
      panelId: "p1",
      lengthValue: 50,
      lengthUnit: "um",
    });
    live(bar("b1"), bar("b2"));
    expect(screen.queryByLabelText("Size scale (%)")).toBeNull();
    expect(screen.queryByLabelText("Color")).toBeNull();
  });
});

describe("labels that differ", () => {
  const [arial, , , georgia] = FONT_SELECT_OPTIONS.map((o) => o.value);
  const font = () => screen.getByLabelText<HTMLSelectElement>("Font");
  const hex = () => screen.getByLabelText<HTMLInputElement>("Color hex");
  const shownFont = () => font().selectedOptions[0]?.textContent;

  it("say so, until they are given one value", () => {
    live(
      textAnno("t1", { font: arial!, bold: true }),
      textAnno("t2", { font: georgia!, color: "#FFFFFF" }),
    );
    const bold = () => screen.getByRole("button", { name: "Bold" });
    expect(shownFont()).toBe("Mixed");
    expect([hex().value, hex().placeholder]).toEqual(["", "Mixed"]);
    expect(bold().getAttribute("aria-pressed")).toBe("false");

    fireEvent.change(font(), { target: { value: georgia } });
    fireEvent.change(hex(), { target: { value: "#00FF00" } });
    fireEvent.blur(hex());
    fireEvent.click(bold());
    expect(shownFont()).toBe("Georgia");
    expect(hex().value).toBe("#00FF00");
    expect(bold().getAttribute("aria-pressed")).toBe("true");
  });

  it("offer the same fonts as one text, and name one that isn't among them", () => {
    live(
      textAnno("t1", { font: "Verdana" }),
      textAnno("t2", { font: "Verdana" }),
    );
    const names = Array.from(font().options, (o) => o.textContent);
    expect(names).toEqual([
      "Verdana",
      ...FONT_SELECT_OPTIONS.map((o) => o.label),
    ]);
    expect(shownFont()).toBe("Verdana");
  });
});

describe("PropertiesPanel routes to MultiAnnoForm when selectedAnnos.length > 1", () => {
  it("renders MultiAnnoForm summary when selectedAnnos has > 1 entry", () => {
    const annos: Annotation[] = [textAnno("t1"), symbolAnno("s1")];
    render(
      <PropertiesPanel
        state={initialFigureState()}
        focusedPanel={undefined}
        selectedAnno={undefined}
        selectedAnnos={annos}
        dispatch={vi.fn()}
        commit={{ markDirty: vi.fn(), flush: vi.fn() }}
        onCalibrate={() => {}}
        onCrop={() => {}}
      />,
    );
    expect(screen.getByTestId("multi-anno-summary")).toBeTruthy();
  });

  it.each([
    ["one", ["t1"]],
    ["several", ["t1", "t2"]],
  ])("offers the other labels too while %s of them is selected", (_n, ids) => {
    const texts = [textAnno("t1"), textAnno("t2")];
    const selected = texts.filter((t) => ids.includes(t.id));
    const onSelectionChange = vi.fn();
    const panel = (annotations: Annotation[]): JSX.Element => (
      <PropertiesPanel
        state={{ ...initialFigureState(), annotations }}
        focusedPanel={undefined}
        selectedAnno={selected.length === 1 ? selected[0] : undefined}
        selectedAnnos={selected}
        selectedAnnotationIds={new Set(ids)}
        onSelectionChange={onSelectionChange}
        dispatch={vi.fn()}
        commit={COMMIT}
        onCalibrate={() => {}}
        onCrop={() => {}}
      />
    );
    const { rerender } = render(panel([...texts, symbolAnno("s1")]));
    fireEvent.click(screen.getByTestId("anno-overview-select-symbol"), {
      shiftKey: true,
    });
    expect(onSelectionChange).toHaveBeenCalledWith(new Set([...ids, "s1"]));

    // With nothing more to add, the form stands alone.
    rerender(panel(selected));
    expect(screen.queryByTestId("annotation-overview")).toBeNull();
  });

  it("falls through to single-select when selectedAnnos has 1 entry", () => {
    render(
      <PropertiesPanel
        state={initialFigureState()}
        focusedPanel={undefined}
        selectedAnno={textAnno("t1")}
        selectedAnnos={[textAnno("t1")]}
        dispatch={vi.fn()}
        commit={{ markDirty: vi.fn(), flush: vi.fn() }}
        onCalibrate={() => {}}
        onCrop={() => {}}
      />,
    );
    expect(screen.queryByTestId("multi-anno-summary")).toBeNull();
    expect(screen.getByLabelText("Text")).toBeTruthy();
  });

  it.each([
    [1, "A panel letter is selected too"],
    [2, "2 panel letters are selected too"],
  ])("tells that %i letters stay as they are", (selectedLetters, words) => {
    render(
      <PropertiesPanel
        state={initialFigureState()}
        focusedPanel={undefined}
        selectedAnno={undefined}
        selectedAnnos={[textAnno("t1")]}
        selectedLetters={selectedLetters}
        dispatch={vi.fn()}
        commit={COMMIT}
        onCalibrate={() => {}}
        onCrop={() => {}}
      />,
    );
    const note = screen.getByTestId("letters-selected");
    expect(note.textContent).toContain(words);
    expect(
      screen.getByRole("button", { name: "Delete annotation" }),
    ).toBeTruthy();
  });

  it("names the letters when nothing else is selected", () => {
    render(
      <PropertiesPanel
        state={initialFigureState()}
        focusedPanel={undefined}
        selectedAnno={undefined}
        selectedAnnos={[]}
        selectedLetters={2}
        dispatch={vi.fn()}
        commit={COMMIT}
        onCalibrate={() => {}}
        onCrop={() => {}}
      />,
    );
    expect(screen.getByTestId("letters-selected").textContent).toContain(
      "2 panel letters are selected.",
    );
    expect(screen.queryByTestId("multi-anno-delete-all")).toBeNull();
  });
});
