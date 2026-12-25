import { describe, it, expect } from "vitest";
import {
  DRAG_MIME,
  dragKindOf,
  FILES_MIME,
  parseDrag,
  parseFiles,
  serializeDrag,
  serializeFiles,
} from "../../src/renderer/dnd/drag-payload";

describe("drag-payload", () => {
  it("round-trips a panel drag", () => {
    const p = { panelId: "panel-7" };
    expect(parseDrag(serializeDrag(p))).toEqual(p);
  });

  it("rejects malformed JSON", () => {
    expect(parseDrag("not-json")).toBe(null);
  });

  it("rejects a missing panelId", () => {
    expect(parseDrag(JSON.stringify({}))).toBe(null);
  });

  it("round-trips files, and gives none for anything else", () => {
    const paths = ["/figs/a b.png", "C:\\figs\\b.png"];
    expect(parseFiles(serializeFiles(paths))).toEqual(paths);
    for (const raw of ["", "{}", '["/a.png",7]']) {
      expect(parseFiles(raw)).toBe(null);
    }
  });

  it("tells files, a drag from another app and an image of the figure apart", () => {
    expect(dragKindOf([DRAG_MIME, "Files"])).toBe(null);
    expect(dragKindOf([FILES_MIME])).toBe("files");
    expect(dragKindOf(["Files"])).toBe("system");
    expect(dragKindOf(["text/plain"])).toBe(null);
  });
});
