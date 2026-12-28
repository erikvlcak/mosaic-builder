// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { GridControls } from "../../src/renderer/components/Toolbar/GridControls";

const defaults = {
  rows: 2,
  cols: 2,
  onChangeRows: () => {},
  onChangeCols: () => {},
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

it("holds nothing about the gutter, and no Reset grid (D15)", () => {
  render(<GridControls {...defaults} />);
  expect(
    screen
      .getByTestId("grid-controls")
      .querySelectorAll("input, select, button"),
  ).toHaveLength(2);
});
