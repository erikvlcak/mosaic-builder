// @vitest-environment jsdom
import { afterEach, describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Thumbnail } from "../../src/renderer/components/Sidebar/Thumbnail";
import type { ImagePoolItem } from "../../src/renderer/model/pool";

function img(id: string): ImagePoolItem {
  return {
    id,
    filename: `${id}.png`,
    filePath: `/x/${id}.png`,
    mime: "image/png",
    width: 10,
    height: 10,
    bitDepth: 8,
  };
}

describe("Thumbnail placed badge", () => {
  it("renders a 'placed' check badge on placed thumbnails", () => {
    render(<Thumbnail item={img("a")} bitmap={undefined} placed />);
    expect(screen.getByTestId("thumb-badge-a")).toBeDefined();
  });

  it("does not render the placed badge on unplaced thumbnails", () => {
    render(<Thumbnail item={img("a")} bitmap={undefined} placed={false} />);
    expect(screen.queryByTestId("thumb-badge-a")).toBeNull();
  });
});

describe("Thumbnail click-to-place", () => {
  it("clicking an unplaced thumbnail calls onSelectForPlace with its id", () => {
    const onSelectForPlace = vi.fn();
    render(
      <Thumbnail
        item={img("a")}
        bitmap={undefined}
        placed={false}
        selectedForPlace={false}
        onSelectForPlace={onSelectForPlace}
      />,
    );
    fireEvent.click(screen.getByTestId("thumb-a"));
    expect(onSelectForPlace).toHaveBeenCalledWith("a");
  });

  it("reflects selected-for-place state with an aria-pressed flag", () => {
    render(
      <Thumbnail
        item={img("a")}
        bitmap={undefined}
        placed={false}
        selectedForPlace
        onSelectForPlace={vi.fn()}
      />,
    );
    expect(screen.getByTestId("thumb-a").getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("pressing Enter on a focused unplaced thumbnail calls onPlaceIntoFirstEmpty", () => {
    const onPlaceIntoFirstEmpty = vi.fn();
    render(
      <Thumbnail
        item={img("a")}
        bitmap={undefined}
        placed={false}
        selectedForPlace={false}
        onSelectForPlace={vi.fn()}
        onPlaceIntoFirstEmpty={onPlaceIntoFirstEmpty}
      />,
    );
    fireEvent.keyDown(screen.getByTestId("thumb-a"), { key: "Enter" });
    expect(onPlaceIntoFirstEmpty).toHaveBeenCalledWith("a");
  });

  it("does not wire click-to-place on placed thumbnails", () => {
    const onSelectForPlace = vi.fn();
    render(
      <Thumbnail
        item={img("a")}
        bitmap={undefined}
        placed
        onSelectForPlace={onSelectForPlace}
      />,
    );
    fireEvent.click(screen.getByTestId("thumb-a"));
    expect(onSelectForPlace).not.toHaveBeenCalled();
  });
});

describe("Thumbnail placed-image dragging", () => {
  it("placed thumbnails are draggable", () => {
    render(<Thumbnail item={img("a")} bitmap={undefined} placed />);
    const el = screen.getByTestId("thumb-a");
    expect(el.getAttribute("draggable")).toBe("true");
  });

  it("dragging a placed thumbnail emits a tray payload and reports the source", () => {
    const onDragSourceChange = vi.fn();
    render(
      <Thumbnail
        item={img("a")}
        bitmap={undefined}
        placed
        onDragSourceChange={onDragSourceChange}
      />,
    );
    const el = screen.getByTestId("thumb-a");
    const setData = vi.fn();
    fireEvent.dragStart(el, {
      dataTransfer: { setData, effectAllowed: "" },
    });
    expect(setData).toHaveBeenCalledWith(
      "application/x-mosaic-drag",
      JSON.stringify({ kind: "tray", imageId: "a" }),
    );
    expect(onDragSourceChange).toHaveBeenCalledWith({
      kind: "tray",
      imageId: "a",
    });
  });
});

/**
 * jsdom has no 2D context. This canvas remembers which bitmap it shows, and
 * forgets it when it is cleared or resized, as a real one does.
 */
function fakeCanvas() {
  const canvas: { shows: unknown } = { shows: null };
  const clear = () => {
    canvas.shows = null;
  };
  const context = {
    fillStyle: "",
    fillRect: clear,
    clearRect: clear,
    drawImage: (bitmap: unknown) => {
      canvas.shows = bitmap;
    },
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    context as unknown as RenderingContext,
  );
  vi.spyOn(HTMLCanvasElement.prototype, "width", "set").mockImplementation(
    clear,
  );
  return canvas;
}

describe("Thumbnail load status", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows the loading mark until the picture is there", () => {
    const { rerender } = render(
      <Thumbnail
        item={img("a")}
        bitmap={undefined}
        placed={false}
        status="loading"
      />,
    );
    expect(screen.getByLabelText("Loading").textContent).toBe("◌");
    expect(screen.getByText("10×10")).toBeDefined();

    rerender(<Thumbnail item={img("a")} bitmap={undefined} placed={false} />);
    expect(screen.queryByLabelText("Loading")).toBeNull();
  });

  it("says an unreadable image can't be read, in place of its size", () => {
    render(
      <Thumbnail
        item={img("a")}
        bitmap={undefined}
        placed={false}
        status="unreadable"
      />,
    );
    expect(screen.getByText("Can't read this image")).toBeDefined();
    expect(screen.queryByText("10×10")).toBeNull();
    expect(screen.queryByLabelText("Loading")).toBeNull();
  });

  it("leaves a missing image as it is, with its size", () => {
    render(
      <Thumbnail item={img("a")} bitmap={undefined} placed status="missing" />,
    );
    expect(screen.getByText("10×10")).toBeDefined();
    expect(screen.queryByText("Can't read this image")).toBeNull();
    expect(screen.queryByLabelText("Loading")).toBeNull();
  });

  it("does not keep the old picture when its bitmap goes away", () => {
    const canvas = fakeCanvas();
    const bitmap: ImageBitmap = { width: 10, height: 10, close: vi.fn() };
    const { rerender } = render(
      <Thumbnail item={img("a")} bitmap={bitmap} placed={false} />,
    );
    expect(canvas.shows).toBe(bitmap);

    rerender(<Thumbnail item={img("a")} bitmap={undefined} placed={false} />);
    expect(canvas.shows).toBeNull();
  });
});
