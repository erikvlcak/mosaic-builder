// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ToastTray } from "../../src/renderer/components/Toasts/ToastTray";

function show() {
  const onHold = vi.fn();
  render(
    <ToastTray
      toasts={[
        { id: "1", kind: "info", message: "Saved a.png" },
        { id: "2", kind: "warning", message: "Check the scale." },
      ]}
      onDismiss={() => {}}
      onHold={onHold}
    />,
  );
  return onHold;
}

describe("ToastTray", () => {
  it("holds the messages while the pointer is on one", () => {
    const onHold = show();
    const toast = screen.getByText("Saved a.png").closest(".toast")!;
    fireEvent.pointerEnter(toast);
    fireEvent.pointerLeave(toast);
    expect(onHold.mock.calls).toEqual([[true], [false]]);
  });

  it("holds them while the focus is on one", () => {
    const onHold = show();
    const [first] = screen.getAllByRole("button");
    fireEvent.focus(first!);
    fireEvent.blur(first!);
    expect(onHold.mock.calls).toEqual([[true], [false]]);
  });

  it("announces a warning at once, as an error", () => {
    show();
    expect(screen.getByRole("alert").textContent).toContain("Check the scale.");
  });
});
