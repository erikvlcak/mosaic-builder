// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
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
  stamp: { bytes: 1, mtimeMs: 1 },
};
const REFUSAL =
  "depth.tif could not be opened: 32-bit images are not supported.";

afterEach(() => {
  vi.unstubAllGlobals();
});

function open(count = 1) {
  const onLocated = vi.fn();
  const onClose = vi.fn();
  const missing = ["a", "b"].slice(0, count).map((id) => ({
    imageId: id,
    filename: id === "a" ? "cells.tif" : "nerve.tif",
    attemptedPaths: [`/old/${id}.tif`],
  }));
  render(
    <RelinkModal missing={missing} onLocated={onLocated} onClose={onClose} />,
  );
  return { onLocated, onClose };
}

const locate = () => screen.getByTestId<HTMLButtonElement>("relink-locate-a");
const done = () => screen.getByTestId<HTMLButtonElement>("relink-done");

async function pick(answer: () => Promise<OpenImagesResult>) {
  const openImages = vi.fn(answer);
  vi.stubGlobal("api", { openImages });
  await act(async () => {
    fireEvent.click(locate());
    await Promise.resolve();
  });
  return openImages;
}
const finds = (file: OpenedImageDto) => () =>
  Promise.resolve({ canceled: false as const, files: [file], refused: [] });

describe("RelinkModal", () => {
  it("hands on a located file at once, so that no way out can lose it", async () => {
    const { onLocated, onClose } = open(2);
    await pick(finds(FOUND));
    expect(onLocated.mock.calls).toEqual([["a", FOUND]]);
    expect(done().disabled).toBe(false);
    fireEvent.click(done());
    expect(onClose).toHaveBeenCalledOnce();
    expect(onLocated).toHaveBeenCalledOnce();
  });

  it("asks for the image by its name, and shows which file was picked", async () => {
    open(2);
    const openImages = await pick(finds(FOUND));
    expect(openImages).toHaveBeenCalledWith("cells.tif");
    const row = screen.getByRole("row", { name: /cells\.tif/ });
    const chosen = within(row).getByText("cells-v2.tif");
    expect(chosen.title).toBe("/new/cells-v2.tif");
  });

  it("names the server that an image is on, and says why it wasn't asked", () => {
    const entry = (id: string, server?: string) => ({
      imageId: id,
      filename: `${id}.tif`,
      attemptedPaths: [],
      ...(server === undefined ? {} : { server }),
    });
    const show = (...missing: ReturnType<typeof entry>[]) =>
      render(
        <RelinkModal missing={missing} onLocated={vi.fn()} onClose={vi.fn()} />,
      );
    const { unmount } = show(entry("a"), entry("b", "lab"));
    const rowText = (name: RegExp) =>
      screen.getByRole("row", { name }).textContent;
    expect(rowText(/a\.tif/)).toContain("Missing");
    expect(rowText(/b\.tif/)).toContain("On server lab");
    expect(screen.getByText(/doesn’t connect to a server/)).toBeTruthy();
    unmount();
    show(entry("a"));
    expect(screen.queryByText(/doesn’t connect to a server/)).toBeNull();
  });

  it("lets a wrong pick be changed", async () => {
    const { onLocated } = open();
    await pick(finds({ ...FOUND, filePath: "/new/wrong.tif", pages: 9 }));
    expect(locate().textContent).toBe("Change…");
    await pick(finds(FOUND));
    expect(onLocated).toHaveBeenLastCalledWith("a", FOUND);
    expect(screen.queryByText("wrong.tif")).toBeNull();
    // It was about the wrong file.
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("says what an image that isn't located means for an export", () => {
    open();
    const dialog = screen.getByRole("dialog", {
      name: "Locate missing images",
    });
    expect(dialog.textContent).toMatch(/can’t be exported/);
    expect(screen.queryByText("Skip")).toBeNull();
  });

  describe("by keyboard", () => {
    it("has the focus from the start and gives it back", () => {
      const before = document.createElement("button");
      document.body.append(before);
      before.focus();
      const { unmount } = render(
        <RelinkModal missing={[]} onLocated={vi.fn()} onClose={vi.fn()} />,
      );
      expect(document.activeElement).toBe(screen.getByRole("dialog"));
      unmount();
      expect(document.activeElement).toBe(before);
      before.remove();
    });

    it("keeps Tab inside", () => {
      open();
      const tab = (shiftKey: boolean) =>
        fireEvent.keyDown(document.activeElement!, { key: "Tab", shiftKey });
      done().focus();
      expect(tab(false)).toBe(false);
      expect(document.activeElement).toBe(locate());
      expect(tab(true)).toBe(false);
      expect(document.activeElement).toBe(done());
      // In between, the browser moves it.
      expect(tab(true)).toBe(true);
    });

    it("Esc closes it, and nothing behind it hears of that", () => {
      const { onClose } = open();
      const behind = vi.fn();
      window.addEventListener("keydown", behind);
      fireEvent.keyDown(locate(), { key: "Escape" });
      window.removeEventListener("keydown", behind);
      expect(onClose).toHaveBeenCalledOnce();
      expect(behind).not.toHaveBeenCalled();
    });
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
    const { onLocated } = open();
    await pick(answer);
    expect(screen.queryByRole("alert")?.textContent).toBe(shown);
    expect(locate().textContent).toBe("Locate…");
    expect(locate().disabled).toBe(false);
    expect(onLocated).not.toHaveBeenCalled();
  });
});
