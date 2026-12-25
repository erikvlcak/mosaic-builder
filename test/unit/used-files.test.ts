import { describe, it, expect } from "vitest";
import { usedBelow, usedFiles } from "../../src/renderer/model/used-files";
import { pathKey } from "../../src/renderer/model/paths";
import { image, panel } from "../helpers/figures";

describe("usedFiles", () => {
  it("counts the panels that show each file, also over two pool items", () => {
    const used = usedFiles({
      pool: [
        { ...image("one"), filePath: "/figs/Zl\u00e1.png" },
        { ...image("two"), filePath: "/figs/Zla\u0301.png" },
        image("alone"),
        image("unplaced"),
      ],
      panels: [
        panel("p1", 0, 0, { imageId: "one" }),
        panel("p2", 0, 1, { imageId: "two" }),
        panel("p3", 1, 0, { imageId: "alone" }),
        panel("p4", 1, 1),
      ],
    });
    expect(used).toEqual(
      new Map([
        [pathKey("/figs/Zl\u00e1.png"), 2],
        [pathKey("/figs/alone.png"), 1],
      ]),
    );
  });
});

describe("usedBelow", () => {
  it("counts each used file once, in every folder above it", () => {
    const used = new Map(
      ["/figs/a.png", "/figs/day 1/b.png", "/figs/day 10/c.png"].map((path) => [
        pathKey(path),
        2,
      ]),
    );
    const below = usedBelow(used);
    expect(below.get(pathKey("/figs"))).toBe(3);
    expect(below.get(pathKey("/figs/day 1"))).toBe(1);
    expect(below.get(pathKey("/"))).toBe(3);
    expect(below.get(pathKey("/fig"))).toBeUndefined();
  });
});
