import { describe, it, expect } from "vitest";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import {
  placedPoolImages,
  scaleAnnotations,
} from "../../src/renderer/model/canvas-dims";
import type {
  Annotation,
  TextAnnotation,
  SymbolAnnotation,
  ScaleBarAnnotation,
} from "../../src/renderer/model/annotations";

function img(width: number, height: number): ImagePoolItem {
  return {
    id: `${width}x${height}`,
    filename: "x.png",
    filePath: "/x.png",
    mime: "image/png",
    width,
    height,
    bitDepth: 8,
  };
}

describe("placedPoolImages", () => {
  it("keeps only pool items whose id is in the placed set", () => {
    const a = img(4000, 100);
    const b = img(100, 3000);
    const placed = placedPoolImages([a, b], new Set([a.id]));
    expect(placed).toEqual([a]);
  });

  it("returns empty when nothing is placed (unplaced tray images don't size)", () => {
    expect(placedPoolImages([img(4000, 3000)], new Set())).toEqual([]);
  });
});

const TEXT: TextAnnotation = {
  id: "t1",
  kind: "text",
  z: 1,
  x: 100,
  y: 200,
  text: "hi",
  font: "system-ui",
  sizePt: 12,
  bold: false,
  italic: false,
  color: "#000000",
};

const SYMBOL: SymbolAnnotation = {
  id: "a1",
  kind: "symbol",
  z: 1,
  symbolId: "arrow-filled-right",
  x: 20,
  y: 30,
  sizePx: 60,
  rotationDeg: 0,
  color: "#000000",
  strokeWidthPx: 2,
  fillMode: "filled",
  strokeStyle: "solid",
};

const SCALE: ScaleBarAnnotation = {
  id: "s1",
  kind: "scalebar",
  z: 1,
  panelId: "p1",
  lengthValue: 100,
  lengthUnit: "um",
};

describe("scaleAnnotations", () => {
  it("returns the same array reference when sx and sy are both 1", () => {
    const arr: Annotation[] = [TEXT, SYMBOL, SCALE];
    const out = scaleAnnotations(arr, 1, 1);
    expect(out).toBe(arr);
  });

  it("scales text x/y", () => {
    const out = scaleAnnotations([TEXT], 2, 3);
    const t = out[0] as TextAnnotation;
    expect(t.x).toBe(200);
    expect(t.y).toBe(600);
    expect(t.sizePt).toBe(12); // unchanged — points are not figure-px
  });

  it("scales symbol x/y but leaves sizePx/rotationDeg/strokeWidthPx alone", () => {
    const out = scaleAnnotations([SYMBOL], 2, 3);
    const a = out[0] as SymbolAnnotation;
    expect(a.x).toBe(40);
    expect(a.y).toBe(90);
    expect(a.sizePx).toBe(60); // unchanged — visual size, not figure coordinate
    expect(a.rotationDeg).toBe(0); // unchanged
    expect(a.strokeWidthPx).toBe(2); // unchanged
  });

  it("leaves scalebar unchanged (corner-anchored, no figure-px coords)", () => {
    const out = scaleAnnotations([SCALE], 2, 3);
    expect(out[0]).toEqual(SCALE);
  });

  it("returns a new array (does not mutate input) when scale != 1", () => {
    const arr: Annotation[] = [TEXT];
    const out = scaleAnnotations(arr, 2, 2);
    expect(out).not.toBe(arr);
    expect(arr[0]).toEqual(TEXT); // input untouched
  });
});
