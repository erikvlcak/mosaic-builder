import { describe, it, expect } from "vitest";
import {
  imagesOf,
  panelsShowing,
  usedFiles,
  usedFolders,
} from "../../src/renderer/model/used-files";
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

describe("a file and a link to it", () => {
  const real = image("real");
  const link = {
    ...image("link"),
    filePath: "/lk/link.png",
    realPath: real.filePath,
  };
  const figure = {
    pool: [real, link],
    panels: [
      panel("p1", 0, 0, { imageId: "real" }),
      panel("p2", 0, 1, { imageId: "link" }),
    ],
  };

  it("are counted as one file", () => {
    expect(usedFiles(figure)).toEqual(new Map([[pathKey(real.filePath), 2]]));
  });

  it("have the same images and panels", () => {
    for (const { filePath: path, realPath } of [
      { realPath: undefined, ...real },
      link,
    ]) {
      expect(imagesOf(figure, { path, realPath })).toEqual(["real", "link"]);
      expect(panelsShowing(figure, { path, realPath })).toEqual(["p1", "p2"]);
    }
  });

  it("count in the folders of both", () => {
    const below = usedFolders(figure);
    expect(below.get(pathKey("/figs"))).toBe(1);
    expect(below.get(pathKey("/lk"))).toBe(1);
    expect(below.get(pathKey("/"))).toBe(1);
  });
});

describe("usedFolders", () => {
  it("counts each used file once, in every folder above it", () => {
    const paths = ["/figs/a.png", "/figs/day 1/b.png", "/figs/day 10/c.png"];
    const pool = [...paths, ...paths].map((filePath, i) => ({
      ...image(String(i)),
      filePath,
    }));
    const below = usedFolders({
      pool: [...pool, { ...image("unplaced"), filePath: "/figs/d.png" }],
      panels: pool.map(({ id }, i) => panel(`p${i}`, 0, i, { imageId: id })),
    });
    expect(below.get(pathKey("/figs"))).toBe(3);
    expect(below.get(pathKey("/figs/day 1"))).toBe(1);
    expect(below.get(pathKey("/"))).toBe(3);
    expect(below.get(pathKey("/fig"))).toBeUndefined();
  });
});
