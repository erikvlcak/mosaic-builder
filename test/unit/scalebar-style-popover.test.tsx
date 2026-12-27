// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { ScalebarStylePopover } from "../../src/renderer/components/Toolbar/ScalebarStylePopover";
import { DEFAULT_GLOBAL_STYLE } from "../../src/renderer/model/global-style";
import type { FigureAction } from "../../src/renderer/model/figure-actions";

type Commit = {
  markDirty: ReturnType<typeof vi.fn>;
  flush: ReturnType<typeof vi.fn>;
};

function setup(): {
  dispatch: ReturnType<typeof vi.fn<(a: FigureAction) => void>>;
  commit: Commit;
  onCornerAll: ReturnType<typeof vi.fn>;
  lastBar: () => (typeof DEFAULT_GLOBAL_STYLE)["scalebar"] | undefined;
} {
  const dispatch = vi.fn<(a: FigureAction) => void>();
  const commit = { markDirty: vi.fn(), flush: vi.fn() };
  const onCornerAll = vi.fn();
  render(
    <ScalebarStylePopover
      globalStyle={DEFAULT_GLOBAL_STYLE}
      dispatch={dispatch}
      commit={commit}
      onCornerAll={onCornerAll}
    />,
  );
  return {
    dispatch,
    commit,
    onCornerAll,
    lastBar: () => {
      const last = dispatch.mock.calls.at(-1)?.[0];
      return last?.type === "SET_GLOBAL_STYLE"
        ? last.style.scalebar
        : undefined;
    },
  };
}

// flush() commits only after markDirty(), so a discrete style change must call
// both, in that order, to become its own undo step (D7).
function expectSealed(commit: Commit): void {
  const dirty = commit.markDirty.mock.invocationCallOrder.at(-1);
  const flushed = commit.flush.mock.invocationCallOrder.at(-1);
  expect(dirty).toBeDefined();
  expect(flushed).toBeDefined();
  expect(dirty!).toBeLessThan(flushed!);
}

describe("ScalebarStylePopover", () => {
  it("Thickness dispatches a transient style edit sealed on blur (B6)", () => {
    const { lastBar, commit } = setup();
    const input = screen.getByLabelText("Thickness (px)");
    fireEvent.change(input, { target: { value: "8" } });
    expect(lastBar()?.thicknessPx).toBe(8);
    expect(commit.markDirty).toHaveBeenCalled();
    expect(commit.flush).not.toHaveBeenCalled();
    fireEvent.blur(input);
    expect(commit.flush).toHaveBeenCalledTimes(1);
  });

  it("Halo is on at first, and turning it off is one undo step", () => {
    const { lastBar, commit } = setup();
    fireEvent.click(screen.getByLabelText("Halo"));
    expect(lastBar()?.halo).toBe(false);
    expectSealed(commit);
  });

  it("one Color writes both the bar and its label", () => {
    const { lastBar } = setup();
    fireEvent.change(screen.getByLabelText("Color hex"), {
      target: { value: "#FF0000" },
    });
    expect(lastBar()?.barColor).toBe("#FF0000");
    expect(lastBar()?.color).toBe("#FF0000");
  });

  it("font, label size, padding and Show label reach the scale-bar style", () => {
    const { lastBar } = setup();
    fireEvent.change(screen.getByLabelText("Font"), {
      target: { value: "Courier New, monospace" },
    });
    expect(lastBar()?.font).toBe("Courier New, monospace");
    fireEvent.change(screen.getByLabelText("Label size (pt)"), {
      target: { value: "14" },
    });
    expect(lastBar()?.sizePt).toBe(14);
    fireEvent.change(screen.getByLabelText("Padding (px)"), {
      target: { value: "12" },
    });
    expect(lastBar()?.paddingPx).toBe(12);
    fireEvent.click(screen.getByLabelText("Show label"));
    expect(lastBar()?.showLabel).toBe(false);
  });

  it("a Font change is sealed as its own step", () => {
    const { commit } = setup();
    fireEvent.change(screen.getByLabelText("Font"), {
      target: { value: "Georgia, serif" },
    });
    expectSealed(commit);
  });

  it("a Show label change is sealed as its own step", () => {
    const { commit } = setup();
    fireEvent.click(screen.getByLabelText("Show label"));
    expectSealed(commit);
  });

  it("'Corner (all bars)' moves every bar and tells the picker (B10)", () => {
    const { dispatch, onCornerAll } = setup();
    const corner = screen.getByRole("group", { name: "Corner (all bars)" });
    fireEvent.click(within(corner).getByRole("button", { name: "Top-left" }));
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_SCALEBAR_CORNER_ALL",
      corner: "tl",
    });
    expect(onCornerAll).toHaveBeenCalledWith("tl");
  });
});
