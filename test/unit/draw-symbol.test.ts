// Path2D is a renderer-process global (CanvasRenderingContext2D's path arg).
// Vitest's node env doesn't ship it, and jsdom doesn't either; we stub it
// with a minimal capturing class so the recorder can verify drawSymbol
// passes the library's pathD string through verbatim. Production code keeps
// calling `new Path2D(pathD)` and gets the real DOM class in Electron.
class FakePath2D {
  constructor(public d: string) {}
}
if (typeof (globalThis as { Path2D?: unknown }).Path2D === "undefined") {
  (globalThis as unknown as { Path2D: typeof FakePath2D }).Path2D = FakePath2D;
}

import { describe, it, expect } from "vitest";
import {
  drawAnnotations,
  type AnnotationDrawDeps,
} from "../../src/renderer/render/draw-annotations";
import { type DrawCtx } from "../../src/renderer/render/draw-figure";
import type { SymbolAnnotation } from "../../src/renderer/model/annotations";
import type { Figure } from "../../src/renderer/model/types";
import { DEFAULT_GLOBAL_STYLE } from "../../src/renderer/model/global-style";
import type { OwnSymbolStyle } from "../../src/renderer/model/own-style";
import { SYMBOL_LIBRARY_BY_ID } from "../../src/renderer/symbols/library";

interface Call {
  op: string;
  args: unknown[];
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
}

function makeRecorder(): DrawCtx & { calls: Call[] } {
  const calls: Call[] = [];
  const ctx: DrawCtx & { calls: Call[] } = {
    calls,
    fillStyle: "",
    strokeStyle: "",
    font: "",
    textAlign: "left" as CanvasTextAlign,
    textBaseline: "top" as CanvasTextBaseline,
    lineWidth: 1,
    lineCap: "butt" as CanvasLineCap,
    lineJoin: "miter" as CanvasLineJoin,
    fillRect(...args) {
      calls.push(snapshot("fillRect", args));
    },
    strokeRect(...args) {
      calls.push(snapshot("strokeRect", args));
    },
    fillText(...args) {
      calls.push(snapshot("fillText", args));
    },
    strokeText(...args) {
      calls.push(snapshot("strokeText", args));
    },
    measureText(text: string) {
      return { width: text.length * 8 };
    },
    drawImage: ((...args: unknown[]) => {
      calls.push(snapshot("drawImage", args));
    }) as DrawCtx["drawImage"],
    save() {
      calls.push(snapshot("save", []));
    },
    restore() {
      calls.push(snapshot("restore", []));
    },
    beginPath() {
      calls.push(snapshot("beginPath", []));
    },
    closePath() {
      calls.push(snapshot("closePath", []));
    },
    rect(...args) {
      calls.push(snapshot("rect", args));
    },
    clip() {
      calls.push(snapshot("clip", []));
    },
    translate(...args) {
      calls.push(snapshot("translate", args));
    },
    scale(...args) {
      calls.push(snapshot("scale", args));
    },
    rotate(...args) {
      calls.push(snapshot("rotate", args));
    },
    moveTo(...args) {
      calls.push(snapshot("moveTo", args));
    },
    lineTo(...args) {
      calls.push(snapshot("lineTo", args));
    },
    stroke(path?: Path2D) {
      calls.push(snapshot("stroke", path === undefined ? [] : [path]));
    },
    fill(path?: Path2D) {
      calls.push(snapshot("fill", path === undefined ? [] : [path]));
    },
    setLineDash(segments: number[]) {
      calls.push(snapshot("setLineDash", [segments.slice()]));
    },
  };
  function snapshot(op: string, args: unknown[]): Call {
    return {
      op,
      args,
      fillStyle: String(ctx.fillStyle),
      strokeStyle: String(ctx.strokeStyle),
      lineWidth: ctx.lineWidth,
    };
  }
  return ctx;
}

const EMPTY_DEPS: AnnotationDrawDeps = {
  panelRectsById: new Map(),
  panelsById: new Map(),
  imagesById: new Map(),
};

function figWithSymbol(annotations: Figure["annotations"]): Figure {
  return {
    canvas: { widthPx: 200, heightPx: 200, background: "#FFF" },
    grid: { rows: 1, cols: 1, gutterPx: 0, gutterColor: "#FFF" },
    panels: [
      {
        panelId: "p1",
        row: 0,
        col: 0,
        kind: "placeholder",
        label: "",
      },
    ],
    annotations,
    globalStyle: DEFAULT_GLOBAL_STYLE,
  };
}

describe("drawSymbol", () => {
  const arrow = (
    own: OwnSymbolStyle,
    more: Partial<SymbolAnnotation> = {},
  ): SymbolAnnotation => ({
    id: "s1",
    kind: "symbol",
    z: 0,
    symbolId: "shape-circle",
    x: 100,
    y: 100,
    sizePx: 50,
    rotationDeg: 0,
    ...more,
    style: {
      color: "#000000",
      strokeWidthPx: 4,
      fillMode: "filled",
      strokeStyle: "solid",
      halo: true,
      ...own,
    },
  });
  // The symbol of 50 px is drawn from a path of 100, so widths are doubled.
  it.each([
    ["filled black", {}, "#FFFFFF", 3, "fill"],
    ["filled white", { color: "#FFFFFF" }, "#000000", 3, "fill"],
    ["outlined", { fillMode: "outlined" as const }, "#FFFFFF", 11, "stroke"],
  ])(
    "the halo of a %s symbol lies under it",
    (_which, style, color, width, own) => {
      const ctx = makeRecorder();
      drawAnnotations(ctx, figWithSymbol([arrow(style)]), EMPTY_DEPS);
      const painted = ctx.calls.filter(
        (c) => c.op === "stroke" || c.op === "fill",
      );
      expect(painted.map((c) => c.op)).toEqual(["stroke", own]);
      expect(painted[0]).toMatchObject({
        strokeStyle: color,
        lineWidth: width,
      });
    },
  );

  it.each([
    ["shape-speech-bubble", true, 1],
    ["shape-speech-bubble", undefined, 0],
    // It was mirrored as another shape. An arrow's angle says it all.
    ["arrow-filled-right", true, 0],
  ])("%s, mirrored: %s", (symbolId, mirrored, times) => {
    const ctx = makeRecorder();
    const symbol = arrow(
      {},
      { symbolId, ...(mirrored === undefined ? {} : { mirrored }) },
    );
    drawAnnotations(ctx, figWithSymbol([symbol]), EMPTY_DEPS);
    const flips = ctx.calls.filter((c) => c.op === "scale" && c.args[0] === -1);
    expect(flips).toHaveLength(times);
  });

  it("filled symbol fills the path and never strokes", () => {
    const ctx = makeRecorder();
    const fig = figWithSymbol([
      {
        id: "s1",
        kind: "symbol",
        z: 0,
        symbolId: "shape-circle",
        x: 100,
        y: 100,
        sizePx: 50,
        rotationDeg: 0,
        style: {
          color: "#112233",
          strokeWidthPx: 4,
          fillMode: "filled",
          strokeStyle: "dashed",
          halo: false,
        },
      },
    ]);
    drawAnnotations(ctx, fig, EMPTY_DEPS);
    expect(ctx.calls.some((c) => c.op === "fill")).toBe(true);
    expect(ctx.calls.some((c) => c.op === "stroke")).toBe(false);
  });

  it("a symbol without settings has the figure's", () => {
    const ctx = makeRecorder();
    const { style: _, ...plain } = arrow({});
    const fig = figWithSymbol([plain]);
    const symbols = {
      ...fig.globalStyle.symbols,
      fillMode: "outlined" as const,
      strokeWidthPx: 3,
      color: "#112233",
      halo: false,
    };
    const globalStyle = { ...fig.globalStyle, symbols };
    drawAnnotations(ctx, { ...fig, globalStyle }, EMPTY_DEPS);
    const lines = ctx.calls.filter((c) => c.op === "stroke");
    expect(lines).toHaveLength(1);
    // Of 50 px, drawn from a path of 100.
    expect(lines[0]).toMatchObject({ strokeStyle: "#112233", lineWidth: 6 });
  });

  it("draws no line of a width of 0, which a canvas would ignore", () => {
    const ctx = makeRecorder();
    const symbol = arrow({ fillMode: "outlined", strokeWidthPx: 0 });
    drawAnnotations(ctx, figWithSymbol([symbol]), EMPTY_DEPS);
    expect(ctx.calls.some((c) => c.op === "stroke")).toBe(false);
  });

  it("outlined symbol strokes the path and never fills", () => {
    const ctx = makeRecorder();
    const fig = figWithSymbol([
      {
        id: "s1",
        kind: "symbol",
        z: 0,
        symbolId: "shape-circle",
        x: 100,
        y: 100,
        sizePx: 50,
        rotationDeg: 0,
        style: {
          color: "#112233",
          strokeWidthPx: 4,
          fillMode: "outlined",
          strokeStyle: "solid",
          halo: false,
        },
      },
    ]);
    drawAnnotations(ctx, fig, EMPTY_DEPS);
    expect(ctx.calls.some((c) => c.op === "stroke")).toBe(true);
    expect(ctx.calls.some((c) => c.op === "fill")).toBe(false);
  });

  it("stroke-only geometry forces outlined rendering even when fillMode=filled", () => {
    const ctx = makeRecorder();
    const fig = figWithSymbol([
      {
        id: "s1",
        kind: "symbol",
        z: 0,
        symbolId: "arrow-line-right",
        x: 100,
        y: 100,
        sizePx: 50,
        rotationDeg: 0,
        style: {
          color: "#112233",
          strokeWidthPx: 4,
          fillMode: "filled",
          strokeStyle: "solid",
          halo: false,
        },
      },
    ]);
    drawAnnotations(ctx, fig, EMPTY_DEPS);
    expect(ctx.calls.some((c) => c.op === "stroke")).toBe(true);
    expect(ctx.calls.some((c) => c.op === "fill")).toBe(false);
  });

  it("solid stroke calls setLineDash([]) and resets after stroking", () => {
    const ctx = makeRecorder();
    const fig = figWithSymbol([
      {
        id: "s1",
        kind: "symbol",
        z: 0,
        symbolId: "shape-circle",
        x: 100,
        y: 100,
        sizePx: 50,
        rotationDeg: 0,
        style: {
          color: "#112233",
          strokeWidthPx: 4,
          fillMode: "outlined",
          strokeStyle: "solid",
          halo: false,
        },
      },
    ]);
    drawAnnotations(ctx, fig, EMPTY_DEPS);
    const dashCalls = ctx.calls.filter((c) => c.op === "setLineDash");
    expect(dashCalls.length).toBeGreaterThanOrEqual(2);
    expect(dashCalls[dashCalls.length - 1]?.args[0]).toEqual([]);
  });

  it("dashed stroke uses a 2-element dash pattern proportional to strokeWidthPx", () => {
    const ctx = makeRecorder();
    const fig = figWithSymbol([
      {
        id: "s1",
        kind: "symbol",
        z: 0,
        symbolId: "shape-circle",
        x: 100,
        y: 100,
        sizePx: 100,
        rotationDeg: 0,
        style: {
          color: "#112233",
          strokeWidthPx: 2,
          fillMode: "outlined",
          strokeStyle: "dashed",
          halo: false,
        },
      },
    ]);
    drawAnnotations(ctx, fig, EMPTY_DEPS);
    const dashCalls = ctx.calls.filter((c) => c.op === "setLineDash");
    const setCall = dashCalls[0];
    const pattern = setCall?.args[0] as number[];
    expect(pattern).toHaveLength(2);
    expect(pattern[0]).toBeGreaterThan(0);
    expect(pattern[1]).toBeGreaterThan(0);
    expect(pattern[0]).toBeCloseTo(16);
    expect(pattern[1]).toBeCloseTo(8);
    expect(dashCalls[dashCalls.length - 1]?.args[0]).toEqual([]);
  });

  it("dotted stroke uses a tighter 2-element dash pattern", () => {
    const ctx = makeRecorder();
    const fig = figWithSymbol([
      {
        id: "s1",
        kind: "symbol",
        z: 0,
        symbolId: "shape-circle",
        x: 100,
        y: 100,
        sizePx: 100,
        rotationDeg: 0,
        style: {
          color: "#112233",
          strokeWidthPx: 2,
          fillMode: "outlined",
          strokeStyle: "dotted",
          halo: false,
        },
      },
    ]);
    drawAnnotations(ctx, fig, EMPTY_DEPS);
    const dashCalls = ctx.calls.filter((c) => c.op === "setLineDash");
    const pattern = dashCalls[0]?.args[0] as number[];
    expect(pattern[0]).toBeCloseTo(3);
    expect(pattern[1]).toBeCloseTo(6);
  });

  it("dash pattern divides by scale so on-screen spacing is constant", () => {
    const ctx = makeRecorder();
    const fig = figWithSymbol([
      {
        id: "s1",
        kind: "symbol",
        z: 0,
        symbolId: "shape-circle",
        x: 100,
        y: 100,
        sizePx: 200,
        rotationDeg: 0,
        style: {
          color: "#112233",
          strokeWidthPx: 2,
          fillMode: "outlined",
          strokeStyle: "dashed",
          halo: false,
        },
      },
    ]);
    drawAnnotations(ctx, fig, EMPTY_DEPS);
    const dashCalls = ctx.calls.filter((c) => c.op === "setLineDash");
    const pattern = dashCalls[0]?.args[0] as number[];
    expect(pattern[0]).toBeCloseTo(8);
    expect(pattern[1]).toBeCloseTo(4);
  });

  it("filled symbol pulls the right path through fill()", () => {
    const ctx = makeRecorder();
    const fig = figWithSymbol([
      {
        id: "s1",
        kind: "symbol",
        z: 0,
        symbolId: "arrow-filled-right",
        x: 100,
        y: 80,
        sizePx: 60,
        rotationDeg: 0,
        style: {
          color: "#FF0000",
          strokeWidthPx: 2,
          fillMode: "filled",
          strokeStyle: "solid",
          halo: false,
        },
      },
    ]);
    drawAnnotations(ctx, fig, EMPTY_DEPS);
    const fillCall = ctx.calls.find((c) => c.op === "fill");
    expect(fillCall?.fillStyle).toBe("#FF0000");
    const path = fillCall?.args[0] as { d: string };
    const def = SYMBOL_LIBRARY_BY_ID.get("arrow-filled-right");
    expect(path.d).toBe(def?.pathD);
  });

  it("rotationDeg is converted to radians (90° → π/2)", () => {
    const ctx = makeRecorder();
    const fig = figWithSymbol([
      {
        id: "s1",
        kind: "symbol",
        z: 0,
        symbolId: "arrow-filled-right",
        x: 0,
        y: 0,
        sizePx: 100,
        rotationDeg: 90,
        style: {
          color: "#000",
          strokeWidthPx: 1,
          fillMode: "filled",
          strokeStyle: "solid",
          halo: false,
        },
      },
    ]);
    drawAnnotations(ctx, fig, EMPTY_DEPS);
    const rot = ctx.calls.find((c) => c.op === "rotate");
    expect(rot).toBeDefined();
    expect(rot?.args[0] as number).toBeCloseTo(Math.PI / 2, 10);
  });

  it("unknown symbolId emits no save/restore/fill/stroke", () => {
    const ctx = makeRecorder();
    const fig = figWithSymbol([
      {
        id: "s1",
        kind: "symbol",
        z: 0,
        symbolId: "ghost",
        x: 100,
        y: 100,
        sizePx: 50,
        rotationDeg: 0,
        style: {
          color: "#112233",
          strokeWidthPx: 2,
          fillMode: "filled",
          strokeStyle: "solid",
          halo: false,
        },
      },
    ]);
    drawAnnotations(ctx, fig, EMPTY_DEPS);
    expect(ctx.calls).toHaveLength(0);
  });

  it("sizePx = 0 is a no-op", () => {
    const ctx = makeRecorder();
    const fig = figWithSymbol([
      {
        id: "s1",
        kind: "symbol",
        z: 0,
        symbolId: "shape-circle",
        x: 100,
        y: 100,
        sizePx: 0,
        rotationDeg: 0,
        style: {
          color: "#112233",
          strokeWidthPx: 2,
          fillMode: "filled",
          strokeStyle: "solid",
          halo: false,
        },
      },
    ]);
    drawAnnotations(ctx, fig, EMPTY_DEPS);
    expect(ctx.calls).toHaveLength(0);
  });
});
