import { describe, it, expect } from "vitest";
import { usedFiles } from "../../src/renderer/model/used-files";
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
