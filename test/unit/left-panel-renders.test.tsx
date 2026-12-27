// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import type { FileRowProps } from "../../src/renderer/components/FileTree/FileRow";
import { initialFigureState } from "../../src/renderer/model/figure-state";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import { fakeDisk, openInApp, settled, stubBrowser } from "../helpers/app";
import { image } from "../helpers/figures";

const drawn = vi.hoisted(() => vi.fn<(path: string) => void>());

// Not memoized, so that it is drawn whenever the list around it is.
vi.mock("../../src/renderer/components/FileTree/FileRow", () => ({
  FileRow: ({ path }: FileRowProps) => {
    drawn(path);
    return <div data-file={path} />;
  },
}));

describe("the left panel", () => {
  stubBrowser();

  it("isn't drawn again while a framed image is panned", async () => {
    const blank = initialFigureState();
    const disk = fakeDisk({ "/pics": ["a.png", "b.png"] });
    await openInApp(
      {
        ...blank,
        pool: [
          { ...image("1"), filePath: "/pics/a.png" },
          { ...image("2"), filePath: "/elsewhere/c.png" },
        ],
        panels: blank.panels.map((p, i) =>
          i < 2
            ? { ...p, imageId: `${i + 1}`, transform: DEFAULT_TRANSFORM }
            : p,
        ),
      },
      disk.api,
    );
    await disk.open("/pics");
    fireEvent.doubleClick(screen.getByTestId("panel-0-0"));
    expect(screen.queryByTestId("frame-chrome")).not.toBeNull();
    await settled();
    expect(new Set(drawn.mock.calls.flat())).toEqual(
      new Set(["/pics/a.png", "/pics/b.png", "/elsewhere/c.png"]),
    );

    drawn.mockClear();
    const undo = screen.getByRole<HTMLButtonElement>("button", {
      name: /undo/i,
    });
    expect(undo.disabled).toBe(true);
    fireEvent.keyDown(document.body, { key: "ArrowRight", shiftKey: true });
    expect(undo.disabled).toBe(false);
    expect(drawn).not.toHaveBeenCalled();
  });
});
