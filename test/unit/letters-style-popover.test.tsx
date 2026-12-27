// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { LettersStylePopover } from "../../src/renderer/components/Toolbar/LettersStylePopover";
import { initialFigureState } from "../../src/renderer/model/figure-state";
import type { FigureState } from "../../src/renderer/model/figure-state";
import type { FigureAction } from "../../src/renderer/model/figure-actions";

type SetGlobalStyle = Extract<FigureAction, { type: "SET_GLOBAL_STYLE" }>;

function setup(state: FigureState = initialFigureState()): {
  dispatch: ReturnType<typeof vi.fn<(a: FigureAction) => void>>;
  commit: {
    markDirty: ReturnType<typeof vi.fn>;
    flush: ReturnType<typeof vi.fn>;
  };
  lastLetters: () => SetGlobalStyle["style"]["letters"] | undefined;
} {
  const dispatch = vi.fn<(a: FigureAction) => void>();
  const commit = { markDirty: vi.fn(), flush: vi.fn() };
  render(
    <LettersStylePopover state={state} dispatch={dispatch} commit={commit} />,
  );
  return {
    dispatch,
    commit,
    lastLetters: () => {
      const last = dispatch.mock.calls.at(-1)?.[0];
      return last?.type === "SET_GLOBAL_STYLE" ? last.style.letters : undefined;
    },
  };
}

// flush() commits only after markDirty(), so a discrete style change must call
// both, in that order, to become its own undo step (D7).
function expectSealed(commit: {
  markDirty: ReturnType<typeof vi.fn>;
  flush: ReturnType<typeof vi.fn>;
}): void {
  const dirty = commit.markDirty.mock.invocationCallOrder.at(-1);
  const flushed = commit.flush.mock.invocationCallOrder.at(-1);
  expect(dirty).toBeDefined();
  expect(flushed).toBeDefined();
  expect(dirty!).toBeLessThan(flushed!);
}

describe("LettersStylePopover", () => {
  it("unticking Halo on a fresh figure turns the halo off and seals the step (B3)", () => {
    // initialFigureState has an empty pool and letters with halo on.
    const { lastLetters, commit } = setup();
    fireEvent.click(screen.getByLabelText("Halo"));
    expect(lastLetters()?.halo).toBe(false);
    expectSealed(commit);
  });

  it("font, italic and background write the figure-wide letter style (B4)", () => {
    const { lastLetters, commit } = setup();
    fireEvent.change(screen.getByLabelText("Font"), {
      target: { value: "Times New Roman, serif" },
    });
    expect(lastLetters()?.font).toBe("Times New Roman, serif");
    expectSealed(commit);
    commit.markDirty.mockClear();
    commit.flush.mockClear();
    // DEFAULT_GLOBAL_STYLE.letters.italic is false, so the click turns it on.
    fireEvent.click(screen.getByRole("button", { name: "Italic" }));
    expect(lastLetters()?.italic).toBe(true);
    expectSealed(commit);
    fireEvent.change(screen.getByLabelText("Background hex"), {
      target: { value: "#00000080" },
    });
    expect(lastLetters()?.bgColor).toBe("#00000080");
  });

  it("None clears the letter background and seals the step", () => {
    const base = initialFigureState();
    const state: FigureState = {
      ...base,
      globalStyle: {
        ...base.globalStyle,
        letters: { ...base.globalStyle.letters, bgColor: "#FFFFFF" },
      },
    };
    const { lastLetters, commit } = setup(state);
    fireEvent.click(screen.getByLabelText("Background transparent"));
    const letters = lastLetters();
    expect(letters).toBeDefined();
    expect("bgColor" in letters!).toBe(false);
    expectSealed(commit);
  });

  it("size, padding and the default corner reach the letter style", () => {
    const { lastLetters, commit } = setup();
    fireEvent.change(screen.getByLabelText("Size (pt)"), {
      target: { value: "16" },
    });
    expect(lastLetters()?.sizePt).toBe(16);
    expect(commit.markDirty).toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Padding (px)"), {
      target: { value: "10" },
    });
    expect(lastLetters()?.paddingPx).toBe(10);
    commit.markDirty.mockClear();
    commit.flush.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Bottom-right" }));
    expect(lastLetters()?.corner).toBe("br");
    expectSealed(commit);
  });

  it("the header toggle turns the letters off (B5)", () => {
    const { dispatch } = setup();
    fireEvent.click(screen.getByTestId("anno-letters-toggle"));
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_LETTERS_ENABLED",
      enabled: false,
    });
  });

  it("the pattern dropdown dispatches SET_LETTER_PATTERN", () => {
    const { dispatch, commit } = setup();
    fireEvent.change(screen.getByLabelText("Pattern"), {
      target: { value: "numeric" },
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_LETTER_PATTERN",
      pattern: "numeric",
    });
    expect(commit.flush).toHaveBeenCalled();
  });

  it("shows 'Reset all letter overrides' only while an override exists", () => {
    const { dispatch } = setup({
      ...initialFigureState(),
      letterOverrides: { p1: { text: "Z" } },
    });
    const btn = screen.getByRole("button", {
      name: /reset all letter overrides/i,
    });
    expect(btn.getAttribute("title")).toBe(
      "Removes the text, font, size, style, color and background set on single letters. All follow the pattern and the style above again.",
    );
    fireEvent.click(btn);
    expect(dispatch).toHaveBeenCalledWith({
      type: "CLEAR_ALL_LETTER_OVERRIDES",
    });
  });

  it("hides the reset button when no override exists", () => {
    setup();
    expect(
      screen.queryByRole("button", { name: /reset all letter overrides/i }),
    ).toBeNull();
  });
});
