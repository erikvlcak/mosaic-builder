// @vitest-environment jsdom
import { describe, it, expect, onTestFinished, vi } from "vitest";
import { useRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { Popover } from "../../src/renderer/components/Popover/Popover";

function Harness({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}): JSX.Element {
  const anchorRef = useRef<HTMLButtonElement>(null);
  return (
    <div>
      <button ref={anchorRef} type="button">
        Anchor
      </button>
      <Popover
        anchorRef={anchorRef}
        open={open}
        onClose={onClose}
        label="Test popover"
      >
        <button type="button">Inside</button>
      </Popover>
      <div data-testid="outside">Canvas</div>
    </div>
  );
}

describe("Popover", () => {
  it("renders nothing while closed and a labelled dialog while open", () => {
    const { rerender } = render(<Harness open={false} onClose={vi.fn()} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    rerender(<Harness open onClose={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Test popover" })).toBeTruthy();
  });

  it("closes on a pointerdown outside and lets that pointerdown through (B7)", () => {
    const onClose = vi.fn();
    const canvasDown = vi.fn();
    render(<Harness open onClose={onClose} />);
    const outside = screen.getByTestId("outside");
    outside.addEventListener("pointerdown", canvasDown);
    fireEvent.pointerDown(outside);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(canvasDown).toHaveBeenCalledTimes(1);
  });

  it("ignores pointerdowns inside the panel and on its anchor (B7)", () => {
    const onClose = vi.fn();
    render(<Harness open onClose={onClose} />);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Inside" }));
    fireEvent.pointerDown(screen.getByRole("button", { name: "Anchor" }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes on Esc before a window bubble listener sees it (B7)", () => {
    const onClose = vi.fn();
    const shortcuts = vi.fn();
    window.addEventListener("keydown", shortcuts);
    render(<Harness open onClose={onClose} />);
    fireEvent.keyDown(screen.getByRole("button", { name: "Inside" }), {
      key: "Escape",
    });
    fireEvent.keyDown(document.body, { key: "a" });
    window.removeEventListener("keydown", shortcuts);
    expect(onClose).toHaveBeenCalledTimes(1);
    // Only the "a" reached the bubble listener; the Escape was stopped.
    expect(shortcuts).toHaveBeenCalledTimes(1);
    expect((shortcuts.mock.calls[0]?.[0] as KeyboardEvent).key).toBe("a");
  });

  it("leaves Esc and outside clicks alone while closed", () => {
    const onClose = vi.fn();
    const shortcuts = vi.fn();
    window.addEventListener("keydown", shortcuts);
    render(<Harness open={false} onClose={onClose} />);
    fireEvent.keyDown(document.body, { key: "Escape" });
    fireEvent.pointerDown(screen.getByTestId("outside"));
    window.removeEventListener("keydown", shortcuts);
    expect(onClose).not.toHaveBeenCalled();
    expect(shortcuts).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["with room for it", 100, 0],
    ["near the right edge", 850, 1024 - 8 - 264 - 850],
  ])("stays inside the window %s", (_where, anchorLeft, left) => {
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(264);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      left: anchorLeft,
      bottom: 124,
    } as DOMRect);
    onTestFinished(() => void vi.restoreAllMocks());
    render(<Harness open onClose={vi.fn()} />);
    const { style } = screen.getByRole("dialog");
    expect(style.left).toBe(`${left}px`);
    // 768 px high, less the button, the gap of 4 and the margin of 8.
    expect(style.maxHeight).toBe("632px");
  });
});
