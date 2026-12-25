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
  it("round-trips an image drag", () => {
    const p = { kind: "image" as const, imageId: "abc" };
    expect(parseDrag(serializeDrag(p))).toEqual(p);
  });

  it("round-trips a panel drag", () => {
    const p = { kind: "panel" as const, panelId: "panel-7" };
    expect(parseDrag(serializeDrag(p))).toEqual(p);
  });

  it("rejects malformed JSON", () => {
    expect(parseDrag("not-json")).toBe(null);
  });

  it("rejects unknown kind", () => {
    expect(parseDrag(JSON.stringify({ kind: "ghost" }))).toBe(null);
  });

  it("rejects missing panelId on panel kind", () => {
    expect(parseDrag(JSON.stringify({ kind: "panel" }))).toBe(null);
  });

  it("rejects non-string imageId on image kind", () => {
    expect(parseDrag(JSON.stringify({ kind: "image", imageId: 7 }))).toBe(null);
  });

  it("round-trips files, and gives none for anything else", () => {
    const paths = ["/figs/a b.png", "C:\\figs\\b.png"];
    expect(parseFiles(serializeFiles(paths))).toEqual(paths);
    for (const raw of ["", "{}", '["/a.png",7]']) {
      expect(parseFiles(raw)).toBe(null);
    }
  });

  it("tells an image of the figure, files and a drag from another app apart", () => {
    expect(dragKindOf([DRAG_MIME])).toBe("image");
    expect(dragKindOf([FILES_MIME])).toBe("files");
    expect(dragKindOf(["Files"])).toBe("system");
    expect(dragKindOf(["text/plain"])).toBe(null);
  });
});
