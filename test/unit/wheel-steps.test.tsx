// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useNoWheelSteps } from "../../src/renderer/hooks/useNoWheelSteps";

function Page(): JSX.Element {
  useNoWheelSteps();
  return (
    <div data-testid="pane" style={{ overflowY: "auto" }}>
      <input type="number" aria-label="Size" />
      <input type="text" aria-label="Name" />
    </div>
  );
}

afterEach(cleanup);

/** False when the browser would do nothing more with it, such as a step. */
const wheel = (name: string, more = {}) =>
  fireEvent.wheel(screen.getByLabelText(name), { deltaY: 40, ...more });

describe("useNoWheelSteps", () => {
  it("scrolls the pane instead of changing the focused number", () => {
    render(<Page />);
    const pane = screen.getByTestId("pane");
    Object.defineProperties(pane, {
      scrollHeight: { value: 500 },
      clientHeight: { value: 100 },
    });
    screen.getByLabelText("Size").focus();
    expect(wheel("Size")).toBe(false);
    expect(pane.scrollTop).toBe(40);
  });

  it("leaves everything else to the browser", () => {
    render(<Page />);
    expect(wheel("Size")).toBe(true);
    screen.getByLabelText("Name").focus();
    expect(wheel("Name")).toBe(true);
  });
});
