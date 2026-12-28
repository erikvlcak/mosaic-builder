import { describe, it, expect } from "vitest";
import { isMenuPress } from "../../src/renderer/interaction/hit-test";
import {
  normalizeWheelPan,
  resolveContextMenu,
  resolveEscape,
  resolvePointerDown,
  resolveWheel,
} from "../../src/renderer/interaction/resolve";
import type {
  MenuHits,
  MenuTarget,
  PointerHit,
  PointerIntent,
  WheelIntent,
} from "../../src/renderer/interaction/intents";

describe("resolveWheel", () => {
  // Every combination of the three inputs — the entire wheel routing table.
  const table: {
    frameMode: boolean;
    zoomModifier: boolean;
    overCanvasPane: boolean;
    expected: WheelIntent;
  }[] = [
    // Outside the canvas pane the wheel is never hijacked.
    {
      frameMode: false,
      zoomModifier: false,
      overCanvasPane: false,
      expected: "native",
    },
    {
      frameMode: false,
      zoomModifier: true,
      overCanvasPane: false,
      expected: "native",
    },
    {
      frameMode: true,
      zoomModifier: false,
      overCanvasPane: false,
      expected: "native",
    },
    {
      frameMode: true,
      zoomModifier: true,
      overCanvasPane: false,
      expected: "native",
    },
    // Base: scroll pans the view, ⌘/Ctrl (or pinch) zooms the view.
    {
      frameMode: false,
      zoomModifier: false,
      overCanvasPane: true,
      expected: "pan-view",
    },
    {
      frameMode: false,
      zoomModifier: true,
      overCanvasPane: true,
      expected: "zoom-view",
    },
    // Frame mode: same verbs, retargeted onto the framed image —
    // position within the pane never matters.
    {
      frameMode: true,
      zoomModifier: false,
      overCanvasPane: true,
      expected: "pan-image",
    },
    {
      frameMode: true,
      zoomModifier: true,
      overCanvasPane: true,
      expected: "zoom-image",
    },
  ];

  for (const row of table) {
    it(`frame=${String(row.frameMode)} mod=${String(row.zoomModifier)} overPane=${String(row.overCanvasPane)} → ${row.expected}`, () => {
      expect(
        resolveWheel({
          frameMode: row.frameMode,
          zoomModifier: row.zoomModifier,
          overCanvasPane: row.overCanvasPane,
        }),
      ).toBe(row.expected);
    });
  }
});

describe("resolvePointerDown", () => {
  it("leaves a press on a framed picture to an armed tool", () => {
    const press = { frameMode: true, spaceHeld: false, button: 0 };
    const hit = "background";
    expect(resolvePointerDown({ ...press, hit })).toBe("frame-drag");
    expect(resolvePointerDown({ ...press, hit, toolArmed: true })).toBe(
      "object-drag-passthrough",
    );
  });

  const HITS: PointerHit[] = ["interactive", "placed-panel", "background"];

  it("middle button pans the view from anywhere, in any mode", () => {
    for (const frameMode of [false, true]) {
      for (const spaceHeld of [false, true]) {
        for (const hit of HITS) {
          expect(
            resolvePointerDown({ frameMode, spaceHeld, button: 1, hit }),
          ).toBe("pan-view");
        }
      }
    }
  });

  it("Space+left-drag pans the view from anywhere, overriding everything", () => {
    for (const frameMode of [false, true]) {
      for (const hit of HITS) {
        expect(
          resolvePointerDown({ frameMode, spaceHeld: true, button: 0, hit }),
        ).toBe("pan-view");
      }
    }
  });

  it("right button is left to the browser (context menu)", () => {
    for (const hit of HITS) {
      expect(
        resolvePointerDown({
          frameMode: false,
          spaceHeld: false,
          button: 2,
          hit,
        }),
      ).toBe("click-through");
    }
  });

  it("a press that opens a menu starts nothing, not even with Space held", () => {
    for (const frameMode of [false, true]) {
      for (const spaceHeld of [false, true]) {
        for (const hit of HITS) {
          const press = { frameMode, spaceHeld, button: 0, hit };
          expect(resolvePointerDown({ ...press, menuPress: true })).toBe(
            "click-through",
          );
        }
      }
    }
  });

  it("Frame mode owns bare left-drag regardless of what's under the cursor", () => {
    for (const hit of HITS) {
      expect(
        resolvePointerDown({
          frameMode: true,
          spaceHeld: false,
          button: 0,
          hit,
        }),
      ).toBe("frame-drag");
    }
  });

  // Base mode hit-test routing: drag moves the thing under the cursor.
  const baseTable: { hit: PointerHit; expected: PointerIntent }[] = [
    { hit: "interactive", expected: "object-drag-passthrough" },
    { hit: "placed-panel", expected: "native-dnd" },
    { hit: "background", expected: "pan-view" },
  ];
  for (const row of baseTable) {
    it(`base mode, left button on ${row.hit} → ${row.expected}`, () => {
      expect(
        resolvePointerDown({
          frameMode: false,
          spaceHeld: false,
          button: 0,
          hit: row.hit,
        }),
      ).toBe(row.expected);
    });
  }
});

describe("isMenuPress", () => {
  it.each([
    ["right button", { button: 2, ctrlKey: false }, true, true],
    ["left button", { button: 0, ctrlKey: false }, false, false],
    ["Ctrl+left", { button: 0, ctrlKey: true }, true, false],
    ["Ctrl+middle", { button: 1, ctrlKey: true }, false, false],
  ])("%s", (_, press, onMac, onWindows) => {
    expect(isMenuPress(press, true)).toBe(onMac);
    expect(isMenuPress(press, false)).toBe(onWindows);
  });
});

describe("resolveContextMenu", () => {
  /** Everything at one point; each row takes away what is on top. */
  const ALL: MenuHits = {
    annotation: { id: "t1", kind: "text" },
    letterPanelId: "p1",
    gutterStrip: true,
    panel: { id: "p1", kind: "empty-panel" },
    gap: { row: 1, col: 0 },
    inFigure: true,
  };
  const noAnnotation = { ...ALL, annotation: null };
  const noLetter = { ...noAnnotation, letterPanelId: null };
  const noStrip = { ...noLetter, gutterStrip: false };
  const noPanel = { ...noStrip, panel: null };
  const noGap = { ...noPanel, gap: null };

  const table: [string, MenuHits, MenuTarget][] = [
    ["annotation", ALL, { kind: "text", annotationId: "t1" }],
    ["letter", noAnnotation, { kind: "letter", panelId: "p1" }],
    ["gutter strip", noLetter, { kind: "gutter" }],
    ["panel", noStrip, { kind: "empty-panel", panelId: "p1" }],
    ["gap", noPanel, { kind: "gap", row: 1, col: 0 }],
    ["the figure's other gutters", noGap, { kind: "gutter" }],
    ["around the figure", { ...noGap, inFigure: false }, { kind: "pane" }],
  ];
  it.each(table)("topmost: %s", (_, hits, expected) => {
    const selectedAnnotationIds = new Set<string>();
    expect(
      resolveContextMenu({ framedPanelId: null, selectedAnnotationIds, hits }),
    ).toEqual(expected);
  });

  it("Frame mode takes every point for the framed image", () => {
    for (const [, hits] of table) {
      expect(
        resolveContextMenu({
          framedPanelId: "p9",
          selectedAnnotationIds: new Set(["t1", "t2"]),
          hits,
        }),
      ).toEqual({ kind: "image", panelId: "p9" });
    }
  });

  it.each<[string, string[], MenuTarget]>([
    [
      "one of several",
      ["t2", "t1"],
      { kind: "annotations", annotationIds: ["t2", "t1"] },
    ],
    ["the only one", ["t1"], { kind: "text", annotationId: "t1" }],
    ["not among them", ["t2", "t3"], { kind: "text", annotationId: "t1" }],
  ])("a selected annotation: %s", (_, selected, expected) => {
    expect(
      resolveContextMenu({
        framedPanelId: null,
        selectedAnnotationIds: new Set(selected),
        hits: ALL,
      }),
    ).toEqual(expected);
  });

  const LETTER: MenuTarget = { kind: "letter", panelId: "p1" };
  it.each<[string, string[], MenuTarget]>([
    [
      "one of several",
      ["t2", "letter:p1"],
      { kind: "annotations", annotationIds: ["t2", "letter:p1"] },
    ],
    ["the only one", ["letter:p1"], LETTER],
    ["not among them", ["t2", "letter:p2"], LETTER],
  ])("a selected letter: %s", (_, selected, expected) => {
    expect(
      resolveContextMenu({
        framedPanelId: null,
        selectedAnnotationIds: new Set(selected),
        hits: noAnnotation,
      }),
    ).toEqual(expected);
  });
});

describe("resolveEscape — one level per press", () => {
  it("armed tool unwinds first, then frame mode, then selections, then nothing", () => {
    expect(
      resolveEscape({ frameMode: true, toolArmed: true, hasSelection: true }),
    ).toBe("disarm-tool");
    expect(
      resolveEscape({ frameMode: true, toolArmed: false, hasSelection: true }),
    ).toBe("exit-frame");
    expect(
      resolveEscape({ frameMode: false, toolArmed: false, hasSelection: true }),
    ).toBe("clear-selections");
    expect(
      resolveEscape({
        frameMode: false,
        toolArmed: false,
        hasSelection: false,
      }),
    ).toBe("none");
  });
});

describe("normalizeWheelPan", () => {
  it("passes pixel deltas through unchanged (trackpad 2-D pan)", () => {
    expect(
      normalizeWheelPan({
        deltaX: 3,
        deltaY: -7,
        deltaMode: 0,
        shiftKey: false,
      }),
    ).toEqual({ dx: 3, dy: -7 });
  });

  it("scales line-mode deltas ×16", () => {
    expect(
      normalizeWheelPan({
        deltaX: 0,
        deltaY: 2,
        deltaMode: 1,
        shiftKey: false,
      }),
    ).toEqual({ dx: 0, dy: 32 });
  });

  it("Shift turns a mouse's vertical wheel horizontal", () => {
    expect(
      normalizeWheelPan({ deltaX: 0, deltaY: 5, deltaMode: 0, shiftKey: true }),
    ).toEqual({ dx: 5, dy: 0 });
  });

  it("Shift does NOT swap axes when the device already pans 2-D", () => {
    expect(
      normalizeWheelPan({ deltaX: 4, deltaY: 5, deltaMode: 0, shiftKey: true }),
    ).toEqual({ dx: 4, dy: 5 });
  });
});
