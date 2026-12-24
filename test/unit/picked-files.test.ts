import { describe, it, expect } from "vitest";
import type { OpenedImageDto } from "../../src/preload/api";
import {
  importNotices,
  poolItemsFrom,
} from "../../src/renderer/image/picked-files";

function file(
  filePath: string,
  header: Partial<OpenedImageDto> = {},
): OpenedImageDto {
  return {
    filePath,
    mime: "image/tiff",
    width: 40000,
    height: 25000,
    bitDepth: 8,
    pages: 1,
    ...header,
  };
}

describe("poolItemsFrom", () => {
  it("makes one pool item per file from its header, in order", () => {
    const calibration = {
      unit: "um",
      pixelsPerUnit: 4,
      source: "tiff-meta",
    } as const;
    const items = poolItemsFrom([
      file("/x/a.tif", { bitDepth: 16, pages: 20, calibration }),
      file("C:\\imgs\\scan.png", { mime: "image/png", width: 3, height: 2 }),
    ]);

    expect(items).toStrictEqual([
      {
        id: items[0]?.id,
        filename: "a.tif",
        filePath: "/x/a.tif",
        mime: "image/tiff",
        width: 40000,
        height: 25000,
        bitDepth: 16,
        calibration,
      },
      {
        id: items[1]?.id,
        filename: "scan.png",
        filePath: "C:\\imgs\\scan.png",
        mime: "image/png",
        width: 3,
        height: 2,
        bitDepth: 8,
      },
    ]);
    expect(items[0]?.id).toBeTruthy();
    expect(items[0]?.id).not.toBe(items[1]?.id);
  });
});

describe("importNotices", () => {
  it("has nothing to say about a batch of ordinary files", () => {
    expect(importNotices({ files: [file("/a.tif")], refused: [] })).toEqual([]);
  });

  it("puts the refused files in one error and the page counts in one info", () => {
    const notices = importNotices({
      files: [
        file("/x/stack.tif", { pages: 20 }),
        file("/x/one.tif"),
        file("/x/pair.tif", { pages: 2 }),
      ],
      refused: ["First refusal.", "Second refusal."],
    });
    expect(notices).toEqual([
      { kind: "error", message: "First refusal.\nSecond refusal." },
      {
        kind: "info",
        message:
          "stack.tif has 20 pages. Only the first one is used.\n" +
          "pair.tif has 2 pages. Only the first one is used.",
      },
    ]);
  });

  it("shows three sentences and counts the rest", () => {
    const refused = ["One.", "Two.", "Three.", "Four.", "Five."];
    const messages = (n: number) =>
      importNotices({ files: [], refused: refused.slice(0, n) }).map(
        (notice) => notice.message,
      );
    expect(messages(3)).toEqual(["One.\nTwo.\nThree."]);
    expect(messages(5)).toEqual(["One.\nTwo.\nThree.\n+2 more"]);
  });
});
