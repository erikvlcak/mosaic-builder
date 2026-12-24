// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { RelinkModal } from "../../src/renderer/components/Modals/RelinkModal";
import type { OpenedImageDto, OpenImagesResult } from "../../src/preload/api";

const FOUND: OpenedImageDto = {
  filePath: "/new/cells-v2.tif",
  mime: "image/tiff",
  width: 40000,
  height: 25000,
  bitDepth: 16,
  pages: 1,
  calibration: { unit: "um", pixelsPerUnit: 4, source: "tiff-meta" },
};
const REFUSAL =
  "depth.tif could not be opened: 32-bit images are not supported.";

afterEach(() => {
  vi.unstubAllGlobals();
});

function open() {
  const onRelinked = vi.fn();
  render(
    <RelinkModal
      missing={[
        {
          imageId: "a",
          filename: "cells.tif",
          attemptedPaths: ["/old/cells.tif"],
        },
      ]}
      onRelinked={onRelinked}
      onClose={() => {}}
    />,
  );
  return onRelinked;
}

const locate = () => screen.getByTestId<HTMLButtonElement>("relink-locate-a");
const done = () => screen.getByTestId<HTMLButtonElement>("relink-done");

async function pick(answer: () => Promise<OpenImagesResult>): Promise<void> {
  vi.stubGlobal("api", { openImages: answer });
  await act(async () => {
    fireEvent.click(locate());
    await Promise.resolve();
  });
}

describe("RelinkModal", () => {
  it("takes the path, size and depth from the header, not the calibration (B-keep6)", async () => {
    const onRelinked = open();
    await pick(() =>
      Promise.resolve({ canceled: false, files: [FOUND], refused: [] }),
    );
    fireEvent.click(done());
    expect(onRelinked).toHaveBeenCalledWith(
      [
        {
          imageId: "a",
          patch: {
            filePath: "/new/cells-v2.tif",
            filename: "cells-v2.tif",
            mime: "image/tiff",
            width: 40000,
            height: 25000,
            bitDepth: 16,
          },
        },
      ],
      [],
    );
  });

  it("says that only the first page of a located file is used (D5)", async () => {
    open();
    const stack = { ...FOUND, filePath: "/new/stack.tif", pages: 20 };
    await pick(() =>
      Promise.resolve({ canceled: false, files: [stack], refused: [] }),
    );
    expect(screen.getByRole("status").textContent).toBe(
      "stack.tif has 20 pages. Only the first one is used.",
    );
  });

  it("says nothing about pages for a file with one", async () => {
    open();
    await pick(() =>
      Promise.resolve({ canceled: false, files: [FOUND], refused: [] }),
    );
    expect(screen.queryByRole("status")).toBeNull();
  });

  it.each<[string, () => Promise<OpenImagesResult>, string | undefined]>([
    [
      "a cancelled dialog",
      () => Promise.resolve({ canceled: true }),
      undefined,
    ],
    [
      "a file of another kind",
      () => Promise.resolve({ canceled: false, files: [], refused: [] }),
      "No file selected.",
    ],
    [
      "a refused file",
      () => Promise.resolve({ canceled: false, files: [], refused: [REFUSAL] }),
      REFUSAL,
    ],
    [
      "a refused file picked together with a fine one",
      () =>
        Promise.resolve({
          canceled: false,
          files: [FOUND],
          refused: [REFUSAL],
        }),
      REFUSAL,
    ],
    [
      "a call that fails",
      () => Promise.reject(new Error("no answer")),
      "no answer",
    ],
  ])("after %s the image can be located again", async (_, answer, shown) => {
    open();
    await pick(answer);
    expect(screen.queryByRole("alert")?.textContent).toBe(shown);
    expect(locate().textContent).toBe("Locate…");
    expect(locate().disabled).toBe(false);
    expect(done().disabled).toBe(true);
  });
});
