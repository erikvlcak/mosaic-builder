import { describe, it, expect } from "vitest";
import { DEFAULT_GLOBAL_STYLE } from "../../src/renderer/model/global-style";
import {
  savedByAnother,
  validateMosaicFile,
  CURRENT_SCHEMA_VERSION,
  type MosaicFile,
} from "../../src/renderer/model/schema";

const MIN_VALID: MosaicFile = {
  schemaVersion: 6,
  app: "mosaic-builder",
  appVersion: "0.1.0",
  createdAt: "2026-05-02T10:00:00Z",
  modifiedAt: "2026-05-02T10:00:00Z",
  canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
  state: {
    pool: [],
    panels: [
      { id: "p1", row: 0, col: 0, rowSpan: 1, colSpan: 1 },
      { id: "p2", row: 0, col: 1, rowSpan: 1, colSpan: 1 },
      { id: "p3", row: 1, col: 0, rowSpan: 1, colSpan: 1 },
      { id: "p4", row: 1, col: 1, rowSpan: 1, colSpan: 1 },
    ],
    rows: 2,
    cols: 2,
    gutterPx: 12,
    gutterColor: "#FFFFFF",
    outerGutter: true,
    annotations: [],
    globalStyle: DEFAULT_GLOBAL_STYLE,
    letterOverrides: {},
    letterPattern: "uppercase",
    layout: {
      kind: "uniform",
      colWeights: [0.5, 0.5],
      rowWeights: [0.5, 0.5],
    },
  },
};

describe("panels that don't fit their grid", () => {
  const cell = (id: string, row: number, col: number, more = {}) => ({
    id,
    row,
    col,
    rowSpan: 1,
    colSpan: 1,
    ...more,
  });
  it.each([
    ["a huge span", [cell("p1", 0, 0, { rowSpan: 1e12 })], /out of bounds/],
    ["a panel below the grid", [cell("p1", 5, 0)], /out of bounds/],
    ["two panels on a cell", [cell("p1", 0, 0), cell("p2", 0, 0)], /overlap/],
    ["two panels with one id", [cell("p1", 0, 0), cell("p1", 0, 1)], /p1/],
  ])("%s is refused", (_what, panels, error) => {
    const state = { ...MIN_VALID.state, panels };
    const r = validateMosaicFile({ ...MIN_VALID, state });
    expect(r.ok ? "" : r.error).toMatch(error);
  });

  it("a grid with a hole is fine", () => {
    const state = { ...MIN_VALID.state, panels: [cell("p1", 1, 1)] };
    expect(validateMosaicFile({ ...MIN_VALID, state }).ok).toBe(true);
  });
});

describe("validateMosaicFile", () => {
  it("CURRENT_SCHEMA_VERSION is 6", () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(6);
  });

  it("accepts a minimal valid file", () => {
    const r = validateMosaicFile(MIN_VALID);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.schemaVersion).toBe(6);
      expect(r.value.state.rows).toBe(2);
    }
  });

  it("rejects a symbol whose mirrored is not a boolean", () => {
    const symbol = {
      id: "s1",
      kind: "symbol",
      z: 0,
      symbolId: "shape-heart",
      x: 10,
      y: 10,
      sizePx: 20,
      rotationDeg: 0,
    };
    const check = (mirrored: unknown) =>
      validateMosaicFile({
        ...MIN_VALID,
        state: { ...MIN_VALID.state, annotations: [{ ...symbol, mirrored }] },
      });
    expect(check(true).ok).toBe(true);
    const bad = check("yes");
    expect(bad.ok ? "" : bad.error).toMatch(/mirrored/);
  });

  it("rejects schemaVersion 5 with a clear error", () => {
    const r = validateMosaicFile({ ...MIN_VALID, schemaVersion: 5 });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toMatch(
        /older format that is not supported|schemaVersion/,
      );
    }
  });

  it.each([
    [true, true],
    [undefined, true],
    ["yes", false],
  ])("reads a scale whose needsCheck is %s: %s", (needsCheck, ok) => {
    const calibration = { unit: "um", pixelsPerUnit: 1, source: "manual" };
    const pool = [
      {
        id: "a",
        filename: "a.png",
        filePath: "/a.png",
        mime: "image/png",
        width: 1,
        height: 1,
        bitDepth: 8,
        calibration: { ...calibration, needsCheck },
      },
    ];
    const result = validateMosaicFile({
      ...MIN_VALID,
      state: { ...MIN_VALID.state, pool },
    });
    expect(result.ok).toBe(ok);
  });

  it("rejects missing schemaVersion with a descriptive error", () => {
    const bad = { ...MIN_VALID } as Record<string, unknown>;
    delete bad.schemaVersion;
    const r = validateMosaicFile(bad);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("schemaVersion");
  });

  it("rejects an unknown future schemaVersion", () => {
    const r = validateMosaicFile({ ...MIN_VALID, schemaVersion: 99 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("schemaVersion");
  });

  it("rejects non-object input (string, null, array)", () => {
    expect(validateMosaicFile("hi").ok).toBe(false);
    expect(validateMosaicFile(null).ok).toBe(false);
    expect(validateMosaicFile([]).ok).toBe(false);
  });

  it("rejects malformed pool entries (missing filename)", () => {
    const bad = {
      ...MIN_VALID,
      state: {
        ...MIN_VALID.state,
        pool: [
          {
            id: "x",
            filePath: "/x",
            mime: "image/png",
            width: 1,
            height: 1,
            bitDepth: 8,
          },
        ],
      },
    };
    const r = validateMosaicFile(bad);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("pool");
  });

  it("accepts pool entries with optional relPath and sha256", () => {
    const ok = {
      ...MIN_VALID,
      state: {
        ...MIN_VALID.state,
        pool: [
          {
            id: "x",
            filename: "x.png",
            filePath: "/abs/x.png",
            relPath: "./images/x.png",
            sha256: "abc123",
            mime: "image/png",
            width: 10,
            height: 10,
            bitDepth: 8,
          },
        ],
      },
    };
    expect(validateMosaicFile(ok).ok).toBe(true);
  });

  it("rejects rows > 10 or rows < 1", () => {
    expect(
      validateMosaicFile({
        ...MIN_VALID,
        state: { ...MIN_VALID.state, rows: 0 },
      }).ok,
    ).toBe(false);
    expect(
      validateMosaicFile({
        ...MIN_VALID,
        state: { ...MIN_VALID.state, rows: 11 },
      }).ok,
    ).toBe(false);
  });

  it("accepts panels with optional `hidden: true`", () => {
    const ok = {
      ...MIN_VALID,
      state: {
        ...MIN_VALID.state,
        panels: [
          { id: "p1", row: 0, col: 0, rowSpan: 1, colSpan: 1, hidden: true },
          { id: "p2", row: 0, col: 1, rowSpan: 1, colSpan: 1 },
          { id: "p3", row: 1, col: 0, rowSpan: 1, colSpan: 1 },
          { id: "p4", row: 1, col: 1, rowSpan: 1, colSpan: 1 },
        ],
      },
    };
    expect(validateMosaicFile(ok).ok).toBe(true);
  });

  it("accepts panels with an in-range transform.crop", () => {
    const ok = {
      ...MIN_VALID,
      state: {
        ...MIN_VALID.state,
        panels: [
          {
            id: "p1",
            row: 0,
            col: 0,
            rowSpan: 1,
            colSpan: 1,
            imageId: "img",
            transform: {
              fit: "contain",
              panX: 0,
              panY: 0,
              zoom: 1,
              rotation: 0,
              flipH: false,
              flipV: false,
              crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.6 },
            },
          },
          { id: "p2", row: 0, col: 1, rowSpan: 1, colSpan: 1 },
          { id: "p3", row: 1, col: 0, rowSpan: 1, colSpan: 1 },
          { id: "p4", row: 1, col: 1, rowSpan: 1, colSpan: 1 },
        ],
      },
    };
    expect(validateMosaicFile(ok).ok).toBe(true);
  });

  it("rejects panels with an out-of-range transform.crop", () => {
    const bad = {
      ...MIN_VALID,
      state: {
        ...MIN_VALID.state,
        panels: [
          {
            id: "p1",
            row: 0,
            col: 0,
            rowSpan: 1,
            colSpan: 1,
            imageId: "img",
            transform: {
              fit: "contain",
              panX: 0,
              panY: 0,
              zoom: 1,
              rotation: 0,
              flipH: false,
              flipV: false,
              crop: { x: 0.6, y: 0, w: 0.5, h: 1 },
            },
          },
          { id: "p2", row: 0, col: 1, rowSpan: 1, colSpan: 1 },
          { id: "p3", row: 1, col: 0, rowSpan: 1, colSpan: 1 },
          { id: "p4", row: 1, col: 1, rowSpan: 1, colSpan: 1 },
        ],
      },
    };
    const r = validateMosaicFile(bad);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("crop");
  });

  it("rejects non-boolean `hidden` field", () => {
    const bad = {
      ...MIN_VALID,
      state: {
        ...MIN_VALID.state,
        panels: [
          { id: "p1", row: 0, col: 0, rowSpan: 1, colSpan: 1, hidden: "yes" },
          { id: "p2", row: 0, col: 1, rowSpan: 1, colSpan: 1 },
          { id: "p3", row: 1, col: 0, rowSpan: 1, colSpan: 1 },
          { id: "p4", row: 1, col: 1, rowSpan: 1, colSpan: 1 },
        ],
      },
    };
    const r = validateMosaicFile(bad);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("hidden");
  });
});

describe("the styles in a project", () => {
  const errorOf = (more: object): string | null => {
    const state = { ...MIN_VALID.state, ...more };
    const r = validateMosaicFile({ ...MIN_VALID, state });
    return r.ok ? null : r.error;
  };
  const place = { id: "a", z: 0, x: 10, y: 10 };
  const ELEMENTS = {
    text: { ...place, kind: "text", text: "hi" },
    symbol: {
      ...place,
      kind: "symbol",
      symbolId: "shape-circle",
      sizePx: 20,
      rotationDeg: 0,
    },
    scalebar: {
      id: "a",
      z: 0,
      kind: "scalebar",
      panelId: "p1",
      lengthValue: 50,
      lengthUnit: "um",
    },
  };

  it.each([
    ["letters", "enabled", "yes"],
    ["letters", "corner", "top"],
    ["letters", "paddingPx", -1],
    ["letters", "bgColor", "none"],
    ["text", "font", 1],
    ["text", "sizePt", 0],
    ["text", "italic", "yes"],
    ["text", "halo", undefined],
    ["symbols", "fillMode", "half"],
    ["symbols", "strokeStyle", "wavy"],
    ["symbols", "strokeWidthPx", -1],
    ["symbols", "newSizePx", 3],
    ["symbols", "newSizePx", 2001],
    ["scalebar", "color", "white"],
    ["scalebar", "thicknessPx", 0],
    ["scalebar", "showLabel", "yes"],
  ] as const)("refuses the figure's %s.%s of %s", (section, field, value) => {
    const style = { ...DEFAULT_GLOBAL_STYLE[section], [field]: value };
    const globalStyle = { ...DEFAULT_GLOBAL_STYLE, [section]: style };
    expect(errorOf({ globalStyle })).toBe(
      `state.globalStyle.${section}.${field}`,
    );
  });

  it("refuses a figure that says nothing about its outer gutter, or a word", () => {
    const { outerGutter: _, ...state } = MIN_VALID.state;
    const message = "state.outerGutter: expected boolean";
    expect(validateMosaicFile({ ...MIN_VALID, state })).toEqual({
      ok: false,
      error: message,
    });
    expect(errorOf({ outerGutter: "yes" })).toBe(message);
  });

  it("refuses a figure without a style for one of the four kinds", () => {
    const { text: _, ...globalStyle } = DEFAULT_GLOBAL_STYLE;
    expect(errorOf({ globalStyle })).toBe(
      "state.globalStyle.text: expected object",
    );
  });

  it.each([
    ["text", { bold: "yes" }, "bold"],
    ["text", { sizePt: -1 }, "sizePt"],
    ["text", { bgColor: "none" }, "bgColor"],
    ["symbol", { strokeStyle: "wavy" }, "strokeStyle"],
    ["symbol", { halo: 1 }, "halo"],
    ["scalebar", { corner: "top" }, "corner"],
    ["scalebar", { thicknessPx: 0 }, "thicknessPx"],
  ] as const)("refuses a %s whose own style is %o", (kind, style, field) => {
    expect(errorOf({ annotations: [{ ...ELEMENTS[kind], style }] })).toBe(
      `state.annotations[0].style.${field}`,
    );
  });

  it("refuses a letter's own corner that is none, and a style that is no object", () => {
    expect(
      errorOf({ letterOverrides: { p1: { style: { corner: "top" } } } }),
    ).toBe("state.letterOverrides.p1.style.corner");
    expect(errorOf({ letterOverrides: { p1: { style: 1 } } })).toBe(
      "state.letterOverrides.p1.style: expected object",
    );
    expect(
      errorOf({ annotations: [{ ...ELEMENTS.text, style: "bold" }] }),
    ).toBe("state.annotations[0].style: expected object");
  });

  it("takes elements with some settings of their own, or none", () => {
    const style = { bgColor: "#FFFFFF00", halo: false };
    expect(
      errorOf({
        annotations: [ELEMENTS.text, { ...ELEMENTS.text, id: "b", style }],
        letterOverrides: { p1: { text: "Z", style } },
      }),
    ).toBeNull();
  });
});

describe("validateMosaicFile folders", () => {
  const withFolders = (folders: unknown) =>
    validateMosaicFile({ ...MIN_VALID, folders });

  it("accepts open folders with and without a relPath", () => {
    const folders = [
      { path: "/figs", relPath: "..", expanded: [".", "Day 1"] },
      { path: "D:\\scans", expanded: [] },
    ];
    expect(withFolders(folders)).toMatchObject({
      ok: true,
      value: { folders },
    });
  });

  it.each([
    ["folders: expected array", {}],
    ["folders[0]: expected object", ["/figs"]],
    ["folders[0].path: expected string", [{ expanded: [] }]],
    [
      "folders[0].relPath: expected string",
      [{ path: "/figs", relPath: 1, expanded: [] }],
    ],
    ["folders[0].expanded: expected array", [{ path: "/figs" }]],
    [
      "folders[0].expanded[1]: expected string",
      [{ path: "/figs", expanded: [".", 2] }],
    ],
  ])("refuses malformed folders with %s", (error, folders) => {
    expect(withFolders(folders)).toEqual({ ok: false, error });
  });
});

describe("savedByAnother", () => {
  it.each([
    [{ ...MIN_VALID, schemaVersion: 5 }, "older"],
    [{ ...MIN_VALID, schemaVersion: 7 }, "newer"],
    [MIN_VALID, null],
    [{ ...MIN_VALID, app: "another", schemaVersion: 1 }, null],
    [{ ...MIN_VALID, schemaVersion: "4" }, null],
    ["text", null],
  ])("%#: tells which version of the app wrote a file", (file, by) => {
    expect(savedByAnother(file)).toBe(by);
  });
});

describe("the layout of a project", () => {
  function fileWith(layoutOverride?: object): unknown {
    return {
      schemaVersion: 6,
      app: "mosaic-builder",
      appVersion: "0.1.0",
      createdAt: "2026-05-09T00:00:00.000Z",
      modifiedAt: "2026-05-09T00:00:00.000Z",
      canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
      state: {
        rows: 2,
        cols: 2,
        gutterPx: 12,
        gutterColor: "#FFFFFF",
        outerGutter: true,
        pool: [],
        panels: [
          { id: "p1", row: 0, col: 0, rowSpan: 1, colSpan: 1 },
          { id: "p2", row: 0, col: 1, rowSpan: 1, colSpan: 1 },
          { id: "p3", row: 1, col: 0, rowSpan: 1, colSpan: 1 },
          { id: "p4", row: 1, col: 1, rowSpan: 1, colSpan: 1 },
        ],
        annotations: [],
        globalStyle: DEFAULT_GLOBAL_STYLE,
        letterOverrides: {},
        letterPattern: "uppercase",
        layout: layoutOverride ?? {
          kind: "uniform",
          colWeights: [0.5, 0.5],
          rowWeights: [0.5, 0.5],
        },
      },
    };
  }

  it("accepts a uniform layout with valid weights", () => {
    const r = validateMosaicFile(fileWith());
    expect(r.ok).toBe(true);
  });

  it("rejects uniform layout with mismatched colWeights length", () => {
    const r = validateMosaicFile(
      fileWith({ kind: "uniform", colWeights: [1.0], rowWeights: [0.5, 0.5] }),
    );
    expect(r.ok).toBe(false);
  });

  it("accepts a free layout with valid rects", () => {
    const r = validateMosaicFile(
      fileWith({
        kind: "free",
        rects: {
          p1: { x: 0, y: 0, w: 100, h: 100 },
        },
      }),
    );
    expect(r.ok).toBe(true);
  });

  it("rejects free layout with non-numeric rect", () => {
    const r = validateMosaicFile(
      fileWith({
        kind: "free",
        rects: { p1: { x: "wrong", y: 0, w: 100, h: 100 } },
      }),
    );
    expect(r.ok).toBe(false);
  });

  it("rejects unknown layout.kind", () => {
    const r = validateMosaicFile(fileWith({ kind: "wat" }));
    expect(r.ok).toBe(false);
  });
});
