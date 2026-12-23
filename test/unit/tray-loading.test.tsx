// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { Tray } from "../../src/renderer/components/Sidebar/Tray";
import type {
  ImageLoadStatus,
  LoadProgress,
} from "../../src/renderer/image/working-copy-store";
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

function tray(
  progress: LoadProgress | null,
  status: ReadonlyMap<string, ImageLoadStatus> = new Map(),
): JSX.Element {
  return (
    <Tray
      pool={[img("a"), img("b"), img("c")]}
      bitmaps={new Map()}
      placedIds={new Set(["b"])}
      status={status}
      progress={progress}
      onAddImagesClick={vi.fn()}
      onRemoveImage={vi.fn()}
    />
  );
}

describe("Tray loading state", () => {
  it("shows the progress in one lasting status line, empty when idle", () => {
    const { rerender } = render(tray({ current: 3, total: 12 }));
    const line = screen.getByRole("status");
    expect(line.textContent).toBe("Loading 3 of 12…");

    rerender(tray(null));
    expect(screen.getByRole("status")).toBe(line);
    expect(line.textContent).toBe("");
  });

  it("puts the line between the Add button and the In tray section", () => {
    render(tray({ current: 1, total: 2 }));
    const line = screen.getByRole("status");
    const after = Node.DOCUMENT_POSITION_FOLLOWING;
    const button = screen.getByTestId("add-images");
    const heading = screen.getByRole("heading", { name: "In tray" });
    expect(button.compareDocumentPosition(line) & after).toBe(after);
    expect(line.compareDocumentPosition(heading) & after).toBe(after);
  });

  it("marks only the images that are loading, placed ones too", () => {
    render(
      tray(
        { current: 1, total: 2 },
        new Map([
          ["a", "loading"],
          ["b", "loading"],
        ]),
      ),
    );
    const mark = (id: string) =>
      within(screen.getByTestId(`thumb-${id}`)).queryByLabelText("Loading");
    expect(mark("a")).not.toBeNull();
    expect(mark("b")).not.toBeNull();
    expect(mark("c")).toBeNull();
  });
});
