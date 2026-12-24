import { describe, it, expect } from "vitest";
import { fullExportSize } from "../../src/renderer/model/export-size";
import { DEFAULT_GLOBAL_STYLE } from "../../src/renderer/model/global-style";
import {
  DEFAULT_TRANSFORM,
  type PanelTransform,
} from "../../src/renderer/model/panels";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import type { Figure } from "../../src/renderer/model/types";
import {
  computePanelRects,
  sourceToFigure,
} from "../../src/renderer/render/coords";
import { exportLayout } from "../../src/renderer/render/export-layout";
import { picturesOf } from "../helpers/export-pictures";

const ITEM: ImagePoolItem = {
  id: "a",
  filename: "a.tif",
  filePath: "/pics/a.tif",
  mime: "image/tiff",
  width: 3000,
  height: 1000,
  bitDepth: 16,
};
const POOL = new Map([[ITEM.id, ITEM]]);

function figureWith(transform: Partial<PanelTransform> = {}): Figure {
  return {
    canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
    grid: { rows: 1, cols: 3, gutterPx: 7, gutterColor: "#FFFFFF" },
    panels: [
      {
        panelId: "p1",
        row: 0,
        col: 0,
        kind: "image",
        imageId: "a",
        transform: { ...DEFAULT_TRANSFORM, ...transform },
      },
      { panelId: "p2", row: 0, col: 1, kind: "placeholder", label: "" },
      {
        panelId: "p3",
        row: 0,
        col: 2,
        kind: "image",
        imageId: "gone",
        transform: DEFAULT_TRANSFORM,
      },
    ],
    annotations: [],
    globalStyle: DEFAULT_GLOBAL_STYLE,
  };
}

function layoutAt(scale: number, figure = figureWith()) {
  return exportLayout(figure, POOL, fullExportSize(800, 600, scale));
}

describe("exportLayout", () => {
  it("lists the placed images that are in the pool, with their files", () => {
    const layout = layoutAt(2);
    const pictures = picturesOf(layout);
    expect([layout.width, layout.height]).toEqual([1600, 1200]);
    expect(pictures).toHaveLength(1);
    expect(pictures[0]).toMatchObject({
      filePath: "/pics/a.tif",
      mime: "image/tiff",
      crop: null,
    });
  });

  it("clips to the panel in whole pixels, rounding its edges and not its size", () => {
    // The first of three columns is 7 to 264 figure px wide and 7 to 593 high.
    expect(picturesOf(layoutAt(1.5))[0]!.clip).toEqual({
      x: 11,
      y: 11,
      width: 396 - 11,
      height: 890 - 11,
    });
  });

  it("paints an empty panel as the editor does: a box with a border of 1 figure px", () => {
    // The second of three columns is 271 to 528 figure px wide.
    const fills = layoutAt(2).panels.filter((p) => p.kind === "fill");
    expect(fills).toEqual([
      {
        kind: "fill",
        clip: { x: 542, y: 14, width: 514, height: 1172 },
        color: [204, 204, 204],
      },
      {
        kind: "fill",
        clip: { x: 544, y: 16, width: 510, height: 1168 },
        color: [238, 238, 238],
      },
    ]);
  });

  // The panels of an old free layout can overlap, and then the order shows.
  it("keeps the panels in the editor's order, empty ones included", () => {
    const figure = figureWith();
    const [picture, empty] = figure.panels;
    const kinds = () => layoutAt(1, figure).panels.map((p) => p.kind);
    expect(kinds()).toEqual(["picture", "fill", "fill"]);
    figure.panels = [empty!, picture!];
    expect(kinds()).toEqual(["fill", "fill", "picture"]);
  });

  // Dragged corners of a free layout may leave the canvas. The image is three
  // times as wide as high, so it is 300 × 100 in the middle of the panel.
  it.each([
    [
      "past the top left",
      { x: -50, y: -30 },
      { x: 0, y: 0, width: 500, height: 740 },
      { x: -100, y: 240 },
    ],
    [
      "past the bottom right",
      { x: 600, y: 300 },
      { x: 1200, y: 600, width: 400, height: 600 },
      { x: 1200, y: 900 },
    ],
    [
      "wholly off the top left",
      { x: -350, y: -450 },
      { x: 0, y: 0, width: 0, height: 0 },
      { x: -700, y: -600 },
    ],
    [
      "wholly off the bottom right",
      { x: 850, y: 650 },
      { x: 1600, y: 1200, width: 0, height: 0 },
      { x: 1700, y: 1600 },
    ],
  ])(
    "keeps the clip on the figure and the image in place: %s",
    (_name, corner, clip, imageCorner) => {
      const figure = figureWith();
      figure.grid.layout = {
        kind: "free",
        rects: { p1: { ...corner, w: 300, h: 400 } },
      };
      const picture = picturesOf(layoutAt(2, figure))[0]!;
      expect(picture.clip).toEqual(clip);
      expect(picture.target).toEqual({
        ...imageCorner,
        width: 600,
        height: 200,
      });
    },
  );

  // `sourceToFigure` is the editor's own mapping from the image to the canvas.
  it.each<[string, Partial<PanelTransform>]>([
    ["contain", {}],
    ["cover", { fit: "cover", panX: 31.5, panY: -12 }],
    ["zoom and pan", { zoom: 3.7, panX: -40, panY: 25 }],
    ["90°", { rotation: 90, zoom: 2 }],
    ["180° and a flip", { rotation: 180, flipH: true, panX: 9 }],
    [
      "crop, 270° and both flips",
      {
        rotation: 270,
        flipH: true,
        flipV: true,
        zoom: 1.6,
        crop: { x: 0.2, y: 0.1, w: 0.5, h: 0.6 },
      },
    ],
  ])("puts the image where the editor does: %s", (_name, transform) => {
    const figure = figureWith(transform);
    const scale = 2.5;
    const { target } = picturesOf(layoutAt(scale, figure))[0]!;
    const rect = computePanelRects(figure)[0]!;
    const t = { ...DEFAULT_TRANSFORM, ...transform };
    const crop = t.crop ?? { x: 0, y: 0, w: 1, h: 1 };
    const corners = [
      [crop.x, crop.y],
      [crop.x + crop.w, crop.y + crop.h],
    ].map(([x = 0, y = 0]) =>
      sourceToFigure(rect, t, 3000, 1000, x * 3000, y * 1000),
    );
    const xs = corners.map((c) => c.fx * scale).sort((a, b) => a - b);
    const ys = corners.map((c) => c.fy * scale).sort((a, b) => a - b);
    expect(target.x).toBeCloseTo(xs[0]!, 6);
    expect(target.x + target.width).toBeCloseTo(xs[1]!, 6);
    expect(target.y).toBeCloseTo(ys[0]!, 6);
    expect(target.y + target.height).toBeCloseTo(ys[1]!, 6);
  });

  it("fills the panel when stretched, whatever the zoom", () => {
    const figure = figureWith({ fit: "stretch", zoom: 4, rotation: 90 });
    const { clip, target } = picturesOf(layoutAt(1, figure))[0]!;
    expect(target).toEqual(clip);
  });

  it.each([
    ["#FFFFFF", "#102030", [16, 32, 48]],
    // Half of 0x33, 0x66, 0xFF over white, then nothing over it.
    ["#3366FF80", "#00000000", [153, 178, 255]],
    // Black at 0x33 / 0xFF = 20 % over red.
    ["#FF0000", "#00000033", [204, 0, 0]],
  ])("flattens %s and %s over white", (background, gutterColor, base) => {
    const figure = figureWith();
    figure.canvas.background = background;
    figure.grid.gutterColor = gutterColor;
    expect(layoutAt(1, figure).base).toEqual(base);
  });
});
