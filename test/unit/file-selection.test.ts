import { describe, expect, it } from "vitest";
import {
  NO_FILES_SELECTED,
  selectedIn,
  selectFile,
  type FileSelection,
} from "../../src/renderer/model/file-selection";

const [A, B, C, D] = ["/a.png", "/b.png", "/c.png", "/d.png"] as const;
const ORDER = [A, B, C, D];
const PLAIN = { range: false, toggle: false };
const SHIFT = { range: true, toggle: false };
const COMMAND = { range: false, toggle: true };

/** Clicks one after the other, and what is selected after each. */
function clicks(...presses: [string, typeof PLAIN][]): {
  files: string[][];
  last: FileSelection;
} {
  let last = NO_FILES_SELECTED;
  const files = presses.map(([path, keys]) => {
    last = selectFile(ORDER, last, path, keys);
    return selectedIn(ORDER, last);
  });
  return { files, last };
}

describe("selectFile", () => {
  it("selects one file, and unselects it when it is the only one", () => {
    expect(clicks([A, PLAIN], [B, PLAIN], [B, PLAIN]).files).toEqual([
      [A],
      [B],
      [],
    ]);
    expect(clicks([A, PLAIN], [B, COMMAND], [B, PLAIN]).files.at(-1)).toEqual([
      B,
    ]);
  });

  it("adds and removes one file with ⌘ or Ctrl, in the order of the list", () => {
    expect(clicks([C, COMMAND], [A, COMMAND], [C, COMMAND]).files).toEqual([
      [C],
      [A, C],
      [A],
    ]);
  });

  it("takes every file from the last click to a Shift-click, both ways", () => {
    expect(clicks([B, PLAIN], [D, SHIFT], [A, SHIFT]).files).toEqual([
      [B],
      [B, C, D],
      [A, B],
    ]);
    // Without an earlier click there is no range.
    expect(clicks([C, SHIFT], [C, SHIFT]).files).toEqual([[C], [C]]);
  });

  it("leaves out what is not in the list any more, or can't be selected", () => {
    const { last } = clicks([A, PLAIN], [C, SHIFT]);
    expect(selectedIn([A, C, D], last)).toEqual([A, C]);
    expect(selectFile([A, C, D], last, B, PLAIN)).toBe(last);
    // `B` is gone, so `C` is the only one left beside the click.
    expect(selectFile([C, D], last, C, PLAIN)).toBe(NO_FILES_SELECTED);
    // The range started at `A`, which is gone.
    expect(selectFile([B, C, D], last, D, SHIFT).paths).toEqual([D]);
  });

  it("knows a file by its name in either spelling", () => {
    const joined = "/\u00e1.png";
    const separate = "/a\u0301.png";
    const selection = selectFile([joined], NO_FILES_SELECTED, separate, PLAIN);
    expect(selectedIn([joined], selection)).toEqual([joined]);
  });
});
