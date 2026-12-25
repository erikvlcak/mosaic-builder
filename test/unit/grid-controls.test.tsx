// @vitest-environment jsdom
import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { GridControls } from "../../src/renderer/components/Toolbar/GridControls";

const defaults = {
  rows: 2,
  cols: 2,
  gutterPx: 12,
  gutterColor: "#FFFFFF",
  outerGutter: true,
  onChangeRows: () => {},
  onChangeCols: () => {},
  onChangeGutterPx: () => {},
  onChangeGutterColor: () => {},
  onChangeOuterGutter: () => {},
};

// A smaller grid takes images out of the figure, and 10 begins with a 1.
describe.each([
  ["grid-rows-input", "onChangeRows"],
  ["grid-cols-input", "onChangeCols"],
])("GridControls: %s", (testId, handler) => {
  function setup(): { input: HTMLInputElement; onChange: () => void } {
    const onChange = vi.fn();
    render(<GridControls {...defaults} {...{ [handler]: onChange }} />);
    return { input: screen.getByTestId<HTMLInputElement>(testId), onChange };
  }
  function type(input: HTMLInputElement, value: string): void {
    // Unlike a step, typing comes with an InputEvent.
    fireEvent.input(input, { target: { value } });
    expect(input.value).toBe(value);
  }

  it.each(["Enter", "blur"])("takes a typed number on %s, once", (end) => {
    const { input, onChange } = setup();
    type(input, "1");
    type(input, "10");
    expect(onChange).not.toHaveBeenCalled();
    if (end === "Enter") fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(10);
  });

  it("goes back to the grid's number when it is left empty", () => {
    const { input, onChange } = setup();
    type(input, "");
    fireEvent.blur(input);
    expect(onChange).not.toHaveBeenCalled();
    expect(input.value).toBe("2");
  });

  it("takes a step of the arrows at once", () => {
    const { input, onChange } = setup();
    fireEvent.change(input, { target: { value: "3" } });
    expect(onChange).toHaveBeenCalledWith(3);
  });
});

describe("GridControls: the gutter width", () => {
  function RoundedGutter(): JSX.Element {
    const [px, setPx] = useState(12);
    return (
      <>
        <button onClick={() => setPx(12)}>Undo</button>
        <span>Now {px}</span>
        <GridControls
          {...defaults}
          gutterPx={px}
          onChangeGutterPx={(n) => setPx(Math.round(n))}
        />
      </>
    );
  }

  it("keeps what is typed while the figure rounds it, until an Undo", () => {
    render(<RoundedGutter />);
    const input = screen.getByTestId<HTMLInputElement>("gutter-px-input");
    const type = (value: string): void => {
      fireEvent.input(input, { target: { value } });
      expect(input.value).toBe(value);
    };
    type("");
    expect(screen.getByText("Now 12")).toBeTruthy();
    type("2.5");
    expect(screen.getByText("Now 3")).toBeTruthy();
    fireEvent.click(screen.getByText("Undo"));
    expect(input.value).toBe("12");
    type("2.5");
    fireEvent.blur(input);
    expect(input.value).toBe("3");
  });
});

describe("GridControls — Reset to uniform grid (spec 11)", () => {
  it("hides the Reset button when layout is uniform", () => {
    render(
      <GridControls
        {...defaults}
        layoutKind="uniform"
        onResetUniform={() => {}}
      />,
    );
    expect(screen.queryByTestId("reset-uniform-grid")).toBeNull();
  });

  it("shows the Reset button when layout is free", () => {
    render(
      <GridControls
        {...defaults}
        layoutKind="free"
        onResetUniform={() => {}}
      />,
    );
    expect(screen.getByTestId("reset-uniform-grid")).toBeTruthy();
  });

  it("clicking Reset calls onResetUniform", () => {
    const onResetUniform = vi.fn();
    render(
      <GridControls
        {...defaults}
        layoutKind="free"
        onResetUniform={onResetUniform}
      />,
    );
    fireEvent.click(screen.getByTestId("reset-uniform-grid"));
    expect(onResetUniform).toHaveBeenCalledTimes(1);
  });
});
