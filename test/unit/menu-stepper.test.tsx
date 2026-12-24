// @vitest-environment jsdom
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ContextMenu } from "../../src/renderer/components/ContextMenu/ContextMenu";
import { MenuStepper } from "../../src/renderer/components/ContextMenu/menu-items";

/** Its owner rounds, as the figure does with the gutter. */
function SizeMenu(): JSX.Element {
  const [size, setSize] = useState(12);
  return (
    <>
      <button onClick={() => setSize(12)}>Undo</button>
      <button onClick={() => setSize(3)}>Redo</button>
      <span>Now {size}</span>
      <ContextMenu x={0} y={0} label="Label" onClose={() => {}}>
        <MenuStepper
          label="Size"
          value={size}
          step={1}
          min={2}
          max={144}
          onChange={(n) => setSize(Math.round(n))}
        />
      </ContextMenu>
    </>
  );
}

function openSize(): HTMLInputElement {
  render(<SizeMenu />);
  return screen.getByRole<HTMLInputElement>("spinbutton", { name: "Size" });
}

function type(input: HTMLInputElement, value: string): void {
  fireEvent.input(input, { target: { value } });
  expect(input.value).toBe(value);
}

describe("MenuStepper", () => {
  // The native Undo leaves the focus in the field.
  it("shows the size that an Undo brings back while it has the focus", () => {
    const input = openSize();
    type(input, "20");
    fireEvent.click(screen.getByText("Undo"));
    expect(input.value).toBe("12");
  });

  it("keeps a decimal that its owner rounds, until an Undo or a Redo", () => {
    const input = openSize();
    for (const typed of ["2", "2.5", "2.55"]) type(input, typed);
    expect(screen.getByText("Now 3")).toBeTruthy();
    fireEvent.click(screen.getByText("Undo"));
    expect(input.value).toBe("12");
    fireEvent.click(screen.getByText("Redo"));
    expect(input.value).toBe("3");
    type(input, "2.5");
    fireEvent.blur(input);
    expect(input.value).toBe("3");
  });

  it("shows what is typed, and limits only the size", () => {
    const input = openSize();
    type(input, "1");
    expect(screen.getByText("Now 2")).toBeTruthy();
    type(input, "15");
    expect(screen.getByText("Now 15")).toBeTruthy();
  });
});
