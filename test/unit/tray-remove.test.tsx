// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Tray } from "../../src/renderer/components/Sidebar/Tray";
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

function renderTray(placedIds: Set<string>, onRemoveImage = vi.fn()) {
  render(
    <Tray
      pool={[img("a"), img("b")]}
      bitmaps={new Map()}
      placedIds={placedIds}
      onAddImagesClick={() => {}}
      onRemoveImage={onRemoveImage}
    />,
  );
  return { onRemoveImage };
}

describe("Tray image removal (4.4)", () => {
  it("clicking an unplaced thumbnail's × calls onRemoveImage with its id", () => {
    const { onRemoveImage } = renderTray(new Set());
    fireEvent.click(screen.getByTestId("thumb-remove-a"));
    expect(onRemoveImage).toHaveBeenCalledTimes(1);
    expect(onRemoveImage).toHaveBeenCalledWith("a");
  });

  it("does not render a remove button on placed thumbnails", () => {
    renderTray(new Set(["a"])); // 'a' placed, 'b' unplaced
    expect(screen.queryByTestId("thumb-remove-a")).toBeNull();
    expect(screen.getByTestId("thumb-remove-b")).toBeDefined();
  });

  it("keeps the × on an image that can't be read", () => {
    const onRemoveImage = vi.fn();
    render(
      <Tray
        pool={[img("a")]}
        bitmaps={new Map()}
        placedIds={new Set()}
        status={new Map([["a", "unreadable"]])}
        onAddImagesClick={() => {}}
        onRemoveImage={onRemoveImage}
      />,
    );
    expect(screen.getByText("Can't read this image")).toBeDefined();
    fireEvent.click(screen.getByTestId("thumb-remove-a"));
    expect(onRemoveImage).toHaveBeenCalledWith("a");
  });
});

describe("Tray click-to-place wiring", () => {
  it("clicking an unplaced thumbnail forwards onSelectThumb with its id", () => {
    const onSelectThumb = vi.fn();
    render(
      <Tray
        pool={[img("a"), img("b")]}
        bitmaps={new Map()}
        placedIds={new Set()}
        onAddImagesClick={() => {}}
        onRemoveImage={vi.fn()}
        selectedThumbId={null}
        onSelectThumb={onSelectThumb}
        onPlaceIntoFirstEmpty={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByTestId("thumb-a"));
    expect(onSelectThumb).toHaveBeenCalledWith("a");
  });

  it("marks the armed thumbnail with aria-pressed", () => {
    render(
      <Tray
        pool={[img("a"), img("b")]}
        bitmaps={new Map()}
        placedIds={new Set()}
        onAddImagesClick={() => {}}
        onRemoveImage={vi.fn()}
        selectedThumbId="a"
        onSelectThumb={vi.fn()}
        onPlaceIntoFirstEmpty={vi.fn()}
      />,
    );
    expect(screen.getByTestId("thumb-a").getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("renders the placed badge on placed thumbnails", () => {
    render(
      <Tray
        pool={[img("a"), img("b")]}
        bitmaps={new Map()}
        placedIds={new Set(["a"])}
        onAddImagesClick={() => {}}
        onRemoveImage={vi.fn()}
      />,
    );
    expect(screen.getByTestId("thumb-badge-a")).toBeDefined();
  });

  it("forwards onDragSourceChange to placed thumbnails so their drag drives the drop preview", () => {
    const onDragSourceChange = vi.fn();
    render(
      <Tray
        pool={[img("a"), img("b")]}
        bitmaps={new Map()}
        placedIds={new Set(["a"])} // "a" placed
        onAddImagesClick={() => {}}
        onRemoveImage={vi.fn()}
        onDragSourceChange={onDragSourceChange}
      />,
    );
    fireEvent.dragStart(screen.getByTestId("thumb-a"), {
      dataTransfer: { setData: vi.fn(), effectAllowed: "" },
    });
    expect(onDragSourceChange).toHaveBeenCalledWith({
      kind: "image",
      imageId: "a",
    });
  });
});
