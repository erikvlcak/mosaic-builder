// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  StyleControls,
  type StylePopoverId,
} from "../../src/renderer/components/Toolbar/StyleControls";
import { initialFigureState } from "../../src/renderer/model/figure-state";
import type { FigureAction } from "../../src/renderer/model/figure-actions";

function Harness({
  dispatch,
}: {
  dispatch: (a: FigureAction) => void;
}): JSX.Element {
  const [open, setOpen] = useState<StylePopoverId | null>(null);
  return (
    <div>
      <StyleControls
        state={initialFigureState()}
        dispatch={dispatch}
        commit={{ markDirty: vi.fn(), flush: vi.fn() }}
        open={open}
        onOpenChange={setOpen}
        onScalebarCornerAll={vi.fn()}
      />
      <div data-testid="canvas">Canvas</div>
    </div>
  );
}

const letters = (): HTMLElement | null =>
  screen.queryByRole("dialog", { name: "Letter style" });
const scalebar = (): HTMLElement | null =>
  screen.queryByRole("dialog", { name: "Scale bar style" });

describe("StyleControls", () => {
  it("opens Letters from an enabled button on a fresh figure (B3)", async () => {
    // initialFigureState: empty tray, nothing selected.
    render(<Harness dispatch={vi.fn()} />);
    const btn = screen.getByTestId<HTMLButtonElement>("style-letters-btn");
    expect(btn.disabled).toBe(false);
    await userEvent.click(btn);
    expect(letters()).toBeTruthy();
    // The Letters body is mounted inside it (its fields: Task 4's test).
    expect(screen.getByLabelText("Halo")).toBeTruthy();
  });

  it("a second click on its button closes it; opening Scale bar closes Letters (B7)", async () => {
    render(<Harness dispatch={vi.fn()} />);
    await userEvent.click(screen.getByTestId("style-letters-btn"));
    await userEvent.click(screen.getByTestId("style-letters-btn"));
    expect(letters()).toBeNull();

    await userEvent.click(screen.getByTestId("style-letters-btn"));
    await userEvent.click(screen.getByTestId("style-scalebar-btn"));
    expect(letters()).toBeNull();
    expect(scalebar()).toBeTruthy();
  });

  it("an outside click and Esc each close it (B7)", async () => {
    render(<Harness dispatch={vi.fn()} />);
    await userEvent.click(screen.getByTestId("style-scalebar-btn"));
    await userEvent.click(screen.getByTestId("canvas"));
    expect(scalebar()).toBeNull();

    await userEvent.click(screen.getByTestId("style-scalebar-btn"));
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(scalebar()).toBeNull();
  });
});
