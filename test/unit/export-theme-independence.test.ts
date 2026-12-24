// @vitest-environment jsdom
import { afterEach, describe, it, expect } from "vitest";
import {
  drawFigureOverlay,
  type DrawCtx,
} from "../../src/renderer/render/draw-figure";
import { exportLayout } from "../../src/renderer/render/export-layout";
import { fullExportSize } from "../../src/renderer/model/export-size";
import { DEFAULT_GLOBAL_STYLE } from "../../src/renderer/model/global-style";
import type { Figure } from "../../src/renderer/model/types";

type Recorder = DrawCtx & {
  fills: string[];
  strokes: string[];
  texts: string[];
};

function recorderFills(): Recorder {
  const fills: string[] = [];
  const strokes: string[] = [];
  const texts: string[] = [];
  const noop = () => {};
  const ctx: Partial<Recorder> = {
    fills,
    strokes,
    texts,
    fillStyle: "",
    strokeStyle: "",
    font: "",
    textAlign: "left" as CanvasTextAlign,
    textBaseline: "top" as CanvasTextBaseline,
    lineWidth: 1,
    lineCap: "butt" as CanvasLineCap,
    lineJoin: "miter" as CanvasLineJoin,
    fillRect() {
      fills.push(String(this.fillStyle));
    },
    strokeRect() {
      strokes.push(String(this.strokeStyle));
    },
    fillText(text: string) {
      texts.push(text);
    },
    strokeText: noop,
    measureText: () => ({ width: 0 }),
    drawImage: noop,
    save: noop,
    restore: noop,
    beginPath: noop,
    closePath: noop,
    rect: noop,
    clip: noop,
    translate: noop,
    scale: noop,
    rotate: noop,
    moveTo: noop,
    lineTo: noop,
    stroke: noop,
    fill: noop,
    setLineDash: noop,
  };
  return ctx as Recorder;
}

const DARK_CHROME = [
  [0x2a, 0x2f, 0x37],
  [0x3a, 0x41, 0x4d],
];

describe("export is theme-independent", () => {
  /** Large enough for the editor to invite a drag into its empty panel. */
  const FIGURE: Figure = {
    canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
    grid: { rows: 1, cols: 1, gutterPx: 6, gutterColor: "#FFFFFF" },
    panels: [{ row: 0, col: 0, kind: "placeholder", label: "" }],
    annotations: [
      {
        id: "t",
        kind: "text",
        z: 0,
        x: 0,
        y: 0,
        text: "Text",
        font: "Arial",
        sizePt: 12,
        bold: false,
        italic: false,
        color: "#123456",
      },
    ],
    globalStyle: DEFAULT_GLOBAL_STYLE,
  };

  afterEach(() => {
    document.documentElement.removeAttribute("data-theme");
  });

  it("paints empty panels in light colours even when the DOM is in dark mode", () => {
    document.documentElement.setAttribute("data-theme", "dark");
    const { panels } = exportLayout(
      FIGURE,
      new Map(),
      fullExportSize(800, 600, 1),
    );
    const colors = panels.map((p) => (p.kind === "fill" ? p.color : null));
    expect(colors).toEqual([
      [204, 204, 204],
      [238, 238, 238],
    ]);
    for (const dark of DARK_CHROME) expect(colors).not.toContainEqual(dark);
  });

  it("produces an identical op-stream across a DOM theme flip", () => {
    const [light, dark] = ["light", "dark"].map((theme) => {
      document.documentElement.setAttribute("data-theme", theme);
      const ctx = recorderFills();
      drawFigureOverlay(ctx, FIGURE, new Map());
      return [ctx.fills, ctx.strokes, ctx.texts];
    });
    expect(dark).toEqual(light);
  });

  it("draws only the annotations on top: no empty panel, caption, canvas or gutter", () => {
    const ctx = recorderFills();
    drawFigureOverlay(ctx, FIGURE, new Map());
    // Any of them would cover the pictures under the overlay.
    expect(ctx.fills).toEqual([]);
    expect(ctx.strokes).toEqual([]);
    expect(ctx.texts).toEqual(["Text"]);
  });
});
