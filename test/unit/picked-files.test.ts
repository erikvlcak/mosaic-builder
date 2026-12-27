import { describe, it, expect } from "vitest";
import type { OpenedImageDto } from "../../src/preload/api";
import type { Calibration } from "../../src/renderer/model/pool";
import {
  importNotices,
  itemsToPlace,
  poolItemsFrom,
} from "../../src/renderer/image/picked-files";
import {
  NO_TYPED_SCALES,
  rememberScales,
} from "../../src/renderer/model/typed-scales";
import { image, panel } from "../helpers/figures";

const STAMP = { bytes: 1, mtimeMs: 1 };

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
    stamp: STAMP,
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
    const items = poolItemsFrom(
      [
        file("/x/a.tif", { bitDepth: 16, pages: 20, calibration }),
        file("C:\\imgs\\scan.png", { mime: "image/png", width: 3, height: 2 }),
      ],
      NO_TYPED_SCALES,
    );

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
        stamp: STAMP,
      },
      {
        id: items[1]?.id,
        filename: "scan.png",
        filePath: "C:\\imgs\\scan.png",
        mime: "image/png",
        width: 3,
        height: 2,
        bitDepth: 8,
        stamp: STAMP,
      },
    ]);
    expect(items[0]?.id).toBeTruthy();
    expect(items[0]?.id).not.toBe(items[1]?.id);
  });
});

describe("a file that is in the project already", () => {
  const scale = (
    pixelsPerUnit: number,
    source: Calibration["source"],
  ): Calibration => ({ unit: "um", pixelsPerUnit, source });
  const copy = (id: string, calibration?: Calibration) => ({
    ...image(id),
    filePath: "/x/Zl\u00e1.tif",
    ...(calibration !== undefined ? { calibration } : {}),
  });
  const again = file("/x/Zla\u0301.tif", {
    calibration: scale(4, "tiff-meta"),
    width: 200,
    height: 100,
  });

  it("starts with the scale typed for it, not one read from a file", () => {
    const pool = [
      copy("1", scale(5, "manual")),
      copy("2", scale(6, "manual")),
      copy("3", scale(7, "tiff-meta")),
      { ...image("4"), calibration: scale(8, "manual") },
    ];
    const typed = rememberScales(NO_TYPED_SCALES, pool);
    const scaleOf = (file: OpenedImageDto) =>
      poolItemsFrom([file], typed)[0]?.calibration;
    expect(scaleOf(again)).toEqual(scale(6, "manual"));
    expect(scaleOf(file("/x/other.tif"))).toBeUndefined();
    // Another size: the typed scale may be wrong for it by now.
    expect(scaleOf({ ...again, width: 100 })).toEqual(scale(4, "tiff-meta"));
  });

  it("is placed from the pool while a copy there has no panel", () => {
    const placed = copy("placed", scale(5, "manual"));
    const state = {
      pool: [placed, copy("free")],
      panels: [panel("p1", 0, 0, { imageId: "placed" })],
    };
    const typed = rememberScales(NO_TYPED_SCALES, state.pool);
    const [first, second] = itemsToPlace([again, again], state, typed);
    expect(first).toBe(state.pool[1]);
    expect(["placed", "free"]).not.toContain(second?.id);
    expect(second?.calibration).toEqual(scale(5, "manual"));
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
        file("/x/stains.tif", { channels: 3 }),
      ],
      refused: ["First refusal.", "Second refusal."],
    });
    expect(notices).toEqual([
      { kind: "error", message: "First refusal.\nSecond refusal." },
      {
        kind: "info",
        message:
          "stack.tif has 20 pages. Only the first one is used.\n" +
          "pair.tif has 2 pages. Only the first one is used.\n" +
          "stains.tif has 3 channels. Only the first one is used.",
      },
    ]);
  });

  it("says a sentence once, however many images have the file", () => {
    const refused = ["One.", "One.", "One.", "Two.", "One."];
    expect(importNotices({ files: [], refused })).toEqual([
      { kind: "error", message: "One.\nTwo." },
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
