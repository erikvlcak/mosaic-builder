// @vitest-environment jsdom
import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LetterAnnoForm } from "../../src/renderer/components/Properties/LetterAnnoForm";
import { DEFAULT_GLOBAL_STYLE } from "../../src/renderer/model/global-style";
import type { LetterOverride } from "../../src/renderer/model/figure-state";
import type { FigureAction } from "../../src/renderer/model/figure-actions";

type SetLetterOverride = Extract<FigureAction, { type: "SET_LETTER_OVERRIDE" }>;

const COMMIT = { markDirty: vi.fn(), flush: vi.fn() };

function lastCall(
  dispatch: ReturnType<typeof vi.fn>,
): SetLetterOverride | undefined {
  return dispatch.mock.calls.at(-1)?.[0] as SetLetterOverride | undefined;
}

describe("LetterAnnoForm", () => {
  it("dispatches a text override when the Text field changes", () => {
    const dispatch = vi.fn();
    render(
      <LetterAnnoForm
        panelId="p1"
        override={undefined}
        derivedText="A"
        globalLetters={DEFAULT_GLOBAL_STYLE.letters}
        dispatch={dispatch}
        commit={COMMIT}
      />,
    );
    const text = screen.getByLabelText("Text");
    fireEvent.change(text, { target: { value: "Hero" } });
    const last = lastCall(dispatch);
    expect(last?.panelId).toBe("p1");
    expect(last?.override).toEqual({ text: "Hero" });
  });

  it("renders the derived label as the Text placeholder when no override", () => {
    render(
      <LetterAnnoForm
        panelId="p1"
        override={undefined}
        derivedText="A"
        globalLetters={DEFAULT_GLOBAL_STYLE.letters}
        dispatch={vi.fn()}
        commit={COMMIT}
      />,
    );
    const textInput = screen.getByLabelText("Text");
    expect(textInput.getAttribute("placeholder")).toBe("A");
  });

  it("toggling 'Use global color' off seeds the override with the global color", async () => {
    const dispatch = vi.fn();
    render(
      <LetterAnnoForm
        panelId="p1"
        override={undefined}
        derivedText="A"
        globalLetters={DEFAULT_GLOBAL_STYLE.letters}
        dispatch={dispatch}
        commit={COMMIT}
      />,
    );
    // Uncheck "Use global color" — the row's checkbox is labeled "Use global color".
    await userEvent.click(screen.getByLabelText(/use global color/i));
    const last = lastCall(dispatch);
    expect(last?.override).toEqual({
      style: { color: DEFAULT_GLOBAL_STYLE.letters.color },
    });
  });

  it("'Reset to global' dispatches a null override", async () => {
    const dispatch = vi.fn();
    render(
      <LetterAnnoForm
        panelId="p1"
        override={{ text: "X", style: { color: "#FF0000" } }}
        derivedText="A"
        globalLetters={DEFAULT_GLOBAL_STYLE.letters}
        dispatch={dispatch}
        commit={COMMIT}
      />,
    );
    const reset = screen.getByRole("button", { name: /reset to global/i });
    expect(reset.title).toBe(
      "Removes this letter's own text, font, size, style, color and background.",
    );
    await userEvent.click(reset);
    const last = lastCall(dispatch);
    expect(last?.override).toBeNull();
  });

  it("clearing the Text field preserves an existing style override", () => {
    const dispatch = vi.fn();
    render(
      <LetterAnnoForm
        panelId="p1"
        override={{ text: "X", style: { color: "#FF0000" } }}
        derivedText="A"
        globalLetters={DEFAULT_GLOBAL_STYLE.letters}
        dispatch={dispatch}
        commit={COMMIT}
      />,
    );
    fireEvent.change(screen.getByLabelText("Text"), { target: { value: "" } });
    const last = lastCall(dispatch);
    expect(last?.override).toEqual({ style: { color: "#FF0000" } });
  });

  it("keeps every style field enabled while its 'Use global' is ticked (B1)", () => {
    render(
      <LetterAnnoForm
        panelId="p1"
        override={undefined}
        derivedText="A"
        globalLetters={DEFAULT_GLOBAL_STYLE.letters}
        dispatch={vi.fn()}
        commit={COMMIT}
      />,
    );
    for (const name of [
      "Font",
      "Size (pt)",
      "Color",
      "Color hex",
      "Background",
      "Background hex",
    ]) {
      const field = screen.getByLabelText<HTMLInputElement>(name);
      expect(field.disabled, name).toBe(false);
    }
    for (const name of ["Bold", "Italic"]) {
      const btn = screen.getByRole<HTMLButtonElement>("button", { name });
      expect(btn.disabled, name).toBe(false);
    }
  });

  it("choosing a Font writes a font-only override and unticks its 'Use global' (B1)", async () => {
    const dispatch = vi.fn();
    const props = {
      panelId: "p1",
      derivedText: "B",
      globalLetters: DEFAULT_GLOBAL_STYLE.letters,
      dispatch,
      commit: COMMIT,
    };
    const { rerender } = render(
      <LetterAnnoForm {...props} override={undefined} />,
    );
    // userEvent, not fireEvent: a disabled <select> ignores a real choice,
    // while fireEvent.change would still reach React's onChange.
    await userEvent.selectOptions(screen.getByLabelText("Font"), "Georgia");
    const override = lastCall(dispatch)?.override;
    expect(override).toEqual({ style: { font: "Georgia, serif" } });

    rerender(<LetterAnnoForm {...props} override={override ?? undefined} />);
    const useGlobal =
      screen.getByLabelText<HTMLInputElement>("Use global font");
    expect(useGlobal.checked).toBe(false);
    const font = screen.getByLabelText<HTMLSelectElement>("Font");
    expect(font.value).toBe("Georgia, serif");
  });

  it("typing a Size writes a size-only override; ticking its 'Use global' drops it (B2)", () => {
    const dispatch = vi.fn();
    const props = {
      panelId: "p1",
      derivedText: "B",
      globalLetters: DEFAULT_GLOBAL_STYLE.letters,
      dispatch,
      commit: COMMIT,
    };
    const { rerender } = render(
      <LetterAnnoForm {...props} override={undefined} />,
    );
    fireEvent.change(screen.getByLabelText("Size (pt)"), {
      target: { value: "18" },
    });
    expect(lastCall(dispatch)?.override).toEqual({ style: { sizePt: 18 } });

    rerender(
      <LetterAnnoForm {...props} override={{ style: { sizePt: 18 } }} />,
    );
    const useGlobal = screen.getByLabelText<HTMLInputElement>(
      "Use global size (pt)",
    );
    expect(useGlobal.checked).toBe(false);
    fireEvent.click(useGlobal);
    // An empty override; the reducer's normalizeOverride turns it into a delete.
    expect(lastCall(dispatch)?.override).toEqual({});
  });

  it("clicking Bold while Style uses global overrides bold only (B1)", () => {
    const dispatch = vi.fn();
    render(
      <LetterAnnoForm
        panelId="p1"
        override={undefined}
        derivedText="B"
        globalLetters={DEFAULT_GLOBAL_STYLE.letters}
        dispatch={dispatch}
        commit={COMMIT}
      />,
    );
    // DEFAULT_GLOBAL_STYLE.letters.bold is true, so the click turns it off.
    fireEvent.click(screen.getByRole("button", { name: "Bold" }));
    expect(lastCall(dispatch)?.override).toEqual({ style: { bold: false } });
  });

  it.each([{ bold: false }, { italic: true }, { bold: false, italic: true }])(
    "ticking Style's 'Use global' drops %o and keeps the other fields",
    (style) => {
      const dispatch = vi.fn();
      render(
        <LetterAnnoForm
          panelId="p1"
          override={{ style: { ...style, sizePt: 18 } }}
          derivedText="B"
          globalLetters={DEFAULT_GLOBAL_STYLE.letters}
          dispatch={dispatch}
          commit={COMMIT}
        />,
      );
      fireEvent.click(screen.getByLabelText("Use global style"));
      expect(lastCall(dispatch)?.override).toEqual({ style: { sizePt: 18 } });
    },
  );

  it("unticking Style's 'Use global' seeds both Bold and Italic", () => {
    const dispatch = vi.fn();
    render(
      <LetterAnnoForm
        panelId="p1"
        override={undefined}
        derivedText="B"
        globalLetters={DEFAULT_GLOBAL_STYLE.letters}
        dispatch={dispatch}
        commit={COMMIT}
      />,
    );
    fireEvent.click(screen.getByLabelText("Use global style"));
    const { bold, italic } = DEFAULT_GLOBAL_STYLE.letters;
    expect(lastCall(dispatch)?.override).toEqual({ style: { bold, italic } });
  });

  it("lets a size of two digits be typed", () => {
    function Form(): JSX.Element {
      const [override, setOverride] = useState<LetterOverride>({});
      return (
        <LetterAnnoForm
          panelId="p1"
          override={override}
          derivedText="A"
          globalLetters={DEFAULT_GLOBAL_STYLE.letters}
          dispatch={(a) => setOverride((a as SetLetterOverride).override!)}
          commit={COMMIT}
        />
      );
    }
    render(<Form />);
    const size = screen.getByLabelText<HTMLInputElement>("Size (pt)");
    for (const typed of ["1", "12"]) {
      fireEvent.input(size, { target: { value: typed } });
      expect(size.value).toBe(typed);
    }
    fireEvent.input(size, { target: { value: "1" } });
    fireEvent.blur(size);
    expect(size.value).toBe("4");
  });
});
