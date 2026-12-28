import { describe, expect, it } from "vitest";
import type {
  MenuHits,
  MenuTarget,
} from "../../src/renderer/interaction/intents";
import {
  hitsOfSelection,
  labelTarget,
  selectedLabelIds,
  selectionFor,
  shownIds,
  targetExists,
  targetRect,
  type CanvasSelection,
} from "../../src/renderer/interaction/menu-target";
import type { Annotation } from "../../src/renderer/model/annotations";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { DEFAULT_GLOBAL_STYLE } from "../../src/renderer/model/global-style";
import type { FreeRect } from "../../src/renderer/model/grid-layout";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import { hitFigure, panel } from "../helpers/figures";

type Kind = MenuTarget["kind"];
/** By kind, so that a new kind of target doesn't compile without its cases. */
type ByKind<T> = { [K in Kind]: T };

const IMAGE: ImagePoolItem = {
  id: "img",
  filename: "a.png",
  filePath: "/a.png",
  mime: "image/png",
  width: 400,
  height: 300,
  bitDepth: 8,
  calibration: { unit: "um", pixelsPerUnit: 1, source: "manual" },
};

const ANNOTATIONS: Annotation[] = [
  {
    id: "text",
    kind: "text",
    z: 1,
    x: 300,
    y: 50,
    text: "cell",
    style: { sizePt: 10 },
  },
  {
    id: "symbol",
    kind: "symbol",
    z: 2,
    symbolId: "shape-square",
    x: 250,
    y: 60,
    sizePx: 40,
    rotationDeg: 0,
    style: { fillMode: "outlined" },
  },
  {
    id: "bar",
    kind: "scalebar",
    z: 3,
    panelId: "image",
    lengthValue: 100,
    lengthUnit: "um",
  },
];

/**
 * 800 × 600 with 12 px gutters: an image, an empty panel, a hidden one and a
 * gap. The columns lie at 12–203 and 215–788, the rows at 12–153 and 165–588.
 */
const STATE: FigureState = {
  ...initialFigureState(),
  layout: {
    kind: "uniform",
    colWeights: [0.25, 0.75],
    rowWeights: [0.25, 0.75],
  },
  pool: [IMAGE, { ...IMAGE, id: "waiting", filePath: "/old/w.png" }],
  panels: [
    panel("image", 0, 0, { imageId: "img", transform: DEFAULT_TRANSFORM }),
    panel("empty", 0, 1),
    panel("hidden", 1, 0, { hidden: true }),
  ],
  annotations: ANNOTATIONS,
};
const NO_LETTERS: FigureState = {
  ...STATE,
  globalStyle: {
    ...DEFAULT_GLOBAL_STYLE,
    letters: { ...DEFAULT_GLOBAL_STYLE.letters, enabled: false },
  },
};

const NOTHING: CanvasSelection = {
  panelId: null,
  annotationIds: new Set(),
  cells: new Set(),
};

describe("selectedLabelIds", () => {
  const annotationIds = new Set([
    ...["gone", "letter:gone", "letter:hidden"],
    ...["letter:image", "symbol", "text"],
  ]);
  const selection = { ...NOTHING, annotationIds };

  it("leaves out annotations and letters that are gone", () => {
    expect(selectedLabelIds(STATE, selection)).toEqual(
      new Set(["letter:image", "symbol", "text"]),
    );
  });

  it("has no letter while letters are off", () => {
    expect(selectedLabelIds(NO_LETTERS, selection)).toEqual(
      new Set(["symbol", "text"]),
    );
  });
});

describe("shownIds", () => {
  const shown = (state: FigureState) =>
    (["letter", "text", "symbol", "scalebar"] as const).map((kind) =>
      shownIds(kind, hitFigure(state)),
    );

  it("has all of a kind, without what is on a hidden panel", () => {
    const [text, symbol, bar] = ANNOTATIONS as [
      Annotation,
      Annotation,
      Annotation,
    ];
    const hidden = { ...text, id: "hidden", panelId: "hidden" } as Annotation;
    const second = { ...text, id: "second" };
    const annotations = [text, symbol, hidden, bar, second];
    expect(shown({ ...STATE, annotations })).toEqual([
      ["letter:image", "letter:empty"],
      ["text", "second"],
      ["symbol"],
      ["bar"],
    ]);
  });

  it("has no letters while they are off, and no label out of view", () => {
    const [image, ...others] = STATE.panels;
    const crop = { x: 0, y: 0, w: 0.5, h: 0.5 };
    const at = (imgU: number) => ({
      imageId: "img",
      panelId: "image",
      anchor: { imgU, imgV: 0.1 },
    });
    const symbol = ANNOTATIONS[1]!;
    expect(
      shown({
        ...NO_LETTERS,
        panels: [
          { ...image!, transform: { ...DEFAULT_TRANSFORM, crop } },
          ...others,
        ],
        annotations: [
          { ...symbol, id: "in", ...at(0.4) } as Annotation,
          { ...symbol, id: "out", ...at(0.9) } as Annotation,
        ],
      }),
    ).toEqual([[], [], ["in"], []]);
  });

  it("has no scale bar that isn't drawn", () => {
    const { calibration: _calibration, ...plain } = IMAGE;
    expect(shown({ ...STATE, pool: [plain] })[3]).toEqual([]);
  });
});

describe("labelTarget", () => {
  it.each<[string, MenuTarget | null]>([
    ["text", { kind: "text", annotationId: "text" }],
    ["symbol", { kind: "symbol", annotationId: "symbol" }],
    ["bar", { kind: "scalebar", annotationId: "bar" }],
    ["letter:image", { kind: "letter", panelId: "image" }],
    ["gone", null],
    ["letter:gone", null],
    ["letter:hidden", null],
  ])("of %s", (id, target) => {
    expect(labelTarget(id, STATE)).toEqual(target);
  });

  it("is none for a letter while letters are off", () => {
    expect(labelTarget("letter:image", NO_LETTERS)).toBeNull();
  });
});

describe("hitsOfSelection", () => {
  const NO_HITS: MenuHits = {
    annotation: null,
    letterPanelId: null,
    gutterStrip: false,
    panel: null,
    gap: null,
    inFigure: false,
  };
  const ids = (...annotationIds: string[]) => ({
    annotationIds: new Set(annotationIds),
  });
  const image = { panel: { id: "image", kind: "image" } } as const;
  const empty = { panel: { id: "empty", kind: "empty-panel" } } as const;
  const hidden = { panel: { id: "hidden", kind: "hidden-panel" } } as const;

  it.each<[string, Partial<CanvasSelection>, Partial<MenuHits>]>([
    ["nothing", {}, {}],
    ["an image", { panelId: "image" }, image],
    ["an empty panel", { panelId: "empty" }, empty],
    ["a hidden panel", { panelId: "hidden" }, hidden],
    ["marked cells", { cells: new Set(["0,1", "0,0"]) }, empty],
    [
      "a panel among marked cells",
      { panelId: "image", cells: new Set(["0,1", "0,0"]) },
      image,
    ],
    [
      "a panel that is gone, and marked cells",
      { panelId: "gone", cells: new Set(["0,1"]) },
      empty,
    ],
    ["only things that are gone", { panelId: "gone", ...ids("gone") }, {}],
    [
      "an annotation, after one that is gone",
      ids("gone", "symbol"),
      { annotation: { id: "symbol", kind: "symbol" } },
    ],
    [
      "a letter, after those of a gone and a hidden panel",
      ids("letter:gone", "letter:hidden", "letter:empty"),
      { letterPanelId: "empty" },
    ],
  ])("of %s", (_name, selection, hits) => {
    expect(hitsOfSelection(STATE, { ...NOTHING, ...selection })).toEqual({
      ...NO_HITS,
      ...hits,
    });
  });

  it("has no letter while letters are off", () => {
    const selection = { ...NOTHING, ...ids("letter:image") };
    expect(hitsOfSelection(NO_LETTERS, selection)).toEqual(NO_HITS);
  });
});

describe("selectionFor", () => {
  const SELECTED: CanvasSelection = {
    panelId: "empty",
    annotationIds: new Set(["text", "symbol", "letter:image"]),
    cells: new Set(["0,0", "0,1"]),
  };
  const { annotationIds, cells } = SELECTED;

  const CASES: ByKind<[MenuTarget, Partial<CanvasSelection>]> = {
    image: [
      { kind: "image", panelId: "image" },
      { panelId: "image", cells },
    ],
    "empty-panel": [
      { kind: "empty-panel", panelId: "empty" },
      { panelId: "empty", cells },
    ],
    // Not one of the marked cells.
    "hidden-panel": [
      { kind: "hidden-panel", panelId: "hidden" },
      { panelId: "hidden" },
    ],
    text: [
      { kind: "text", annotationId: "text" },
      { annotationIds: new Set(["text"]) },
    ],
    symbol: [
      { kind: "symbol", annotationId: "symbol" },
      { annotationIds: new Set(["symbol"]) },
    ],
    scalebar: [
      { kind: "scalebar", annotationId: "bar" },
      { annotationIds: new Set(["bar"]) },
    ],
    annotations: [
      { kind: "annotations", annotationIds: ["text", "symbol"] },
      { annotationIds },
    ],
    letter: [
      { kind: "letter", panelId: "empty" },
      { annotationIds: new Set(["letter:empty"]) },
    ],
    gap: [{ kind: "gap", row: 1, col: 1 }, {}],
    gutter: [{ kind: "gutter" }, {}],
    pane: [{ kind: "pane" }, {}],
    file: [{ kind: "file", path: "/pics/a.png" }, {}],
    folder: [{ kind: "folder", path: "/pics", isOpenFolder: true }, {}],
    "other-image": [{ kind: "other-image", path: "/old/w.png" }, {}],
  };

  it.each(Object.entries(CASES))("%s", (_kind, [target, expected]) => {
    expect(selectionFor(target, STATE, SELECTED)).toEqual({
      ...NOTHING,
      ...expected,
    });
  });

  it("unmarks the cell of a panel that is the only one marked", () => {
    const target: MenuTarget = { kind: "image", panelId: "image" };
    const selection = { ...NOTHING, cells: new Set(["0,0"]) };
    expect(selectionFor(target, STATE, selection)).toEqual({
      ...NOTHING,
      panelId: "image",
    });
  });
});

describe("targetExists", () => {
  const CASES: ByKind<{ there: MenuTarget[]; gone: MenuTarget[] }> = {
    image: {
      there: [{ kind: "image", panelId: "image" }],
      gone: [
        { kind: "image", panelId: "gone" },
        // Its image was taken out.
        { kind: "image", panelId: "empty" },
      ],
    },
    "empty-panel": {
      there: [{ kind: "empty-panel", panelId: "empty" }],
      gone: [
        { kind: "empty-panel", panelId: "image" },
        { kind: "empty-panel", panelId: "hidden" },
      ],
    },
    "hidden-panel": {
      there: [{ kind: "hidden-panel", panelId: "hidden" }],
      gone: [{ kind: "hidden-panel", panelId: "empty" }],
    },
    gap: {
      there: [{ kind: "gap", row: 1, col: 1 }],
      gone: [
        { kind: "gap", row: 0, col: 0 },
        { kind: "gap", row: 1, col: 0 },
        { kind: "gap", row: 2, col: 1 },
      ],
    },
    text: {
      there: [{ kind: "text", annotationId: "text" }],
      gone: [{ kind: "text", annotationId: "gone" }],
    },
    symbol: {
      there: [{ kind: "symbol", annotationId: "symbol" }],
      gone: [{ kind: "symbol", annotationId: "gone" }],
    },
    scalebar: {
      there: [{ kind: "scalebar", annotationId: "bar" }],
      gone: [{ kind: "scalebar", annotationId: "gone" }],
    },
    annotations: {
      there: [
        { kind: "annotations", annotationIds: ["text", "bar", "letter:image"] },
      ],
      gone: [
        { kind: "annotations", annotationIds: ["text", "gone"] },
        { kind: "annotations", annotationIds: ["text", "letter:hidden"] },
      ],
    },
    letter: {
      there: [
        { kind: "letter", panelId: "image" },
        { kind: "letter", panelId: "empty" },
      ],
      gone: [
        { kind: "letter", panelId: "hidden" },
        { kind: "letter", panelId: "gone" },
      ],
    },
    "other-image": {
      there: [{ kind: "other-image", path: "/old/w.png" }],
      gone: [{ kind: "other-image", path: "/old/gone.png" }],
    },
    // The figure doesn't know them.
    file: { there: [{ kind: "file", path: "/pics/a.png" }], gone: [] },
    folder: {
      there: [{ kind: "folder", path: "/pics", isOpenFolder: true }],
      gone: [],
    },
    gutter: { there: [{ kind: "gutter" }], gone: [] },
    pane: { there: [{ kind: "pane" }], gone: [] },
  };

  it.each(Object.entries(CASES))("%s", (_kind, { there, gone }) => {
    expect(there.filter((t) => !targetExists(t, STATE))).toEqual([]);
    expect(gone.filter((t) => targetExists(t, STATE))).toEqual([]);
  });

  it("has no letter while letters are off", () => {
    const letter: MenuTarget = { kind: "letter", panelId: "image" };
    expect(targetExists(letter, NO_LETTERS)).toBe(false);
  });
});

describe("targetRect", () => {
  function rectIn(state: FigureState, target: MenuTarget): FreeRect | null {
    return targetRect(target, state, hitFigure(state));
  }

  const CASES: ByKind<[MenuTarget, FreeRect | null]> = {
    image: [
      { kind: "image", panelId: "image" },
      { x: 12, y: 12, w: 191, h: 141 },
    ],
    "empty-panel": [
      { kind: "empty-panel", panelId: "empty" },
      { x: 215, y: 12, w: 573, h: 141 },
    ],
    "hidden-panel": [
      { kind: "hidden-panel", panelId: "hidden" },
      { x: 12, y: 165, w: 191, h: 423 },
    ],
    text: [
      { kind: "text", annotationId: "text" },
      { x: 300, y: 50, w: 24, h: 12 },
    ],
    symbol: [
      { kind: "symbol", annotationId: "symbol" },
      { x: 230, y: 40, w: 40, h: 40 },
    ],
    // 100 µm of an image drawn at 0.47 of its size, 8 px from its corner. The
    // image is 3 px narrower than its panel.
    scalebar: [
      { kind: "scalebar", annotationId: "bar" },
      { x: 146.5, y: 126.5, w: 47, h: 18.5 },
    ],
    annotations: [
      {
        kind: "annotations",
        // The letter begins at 221, 18, above and left of the symbol.
        annotationIds: ["text", "symbol", "gone", "letter:empty"],
      },
      { x: 221, y: 18, w: 103, h: 62 },
    ],
    letter: [
      { kind: "letter", panelId: "empty" },
      { x: 221, y: 18, w: 8, h: 14.4 },
    ],
    gap: [{ kind: "gap", row: 1, col: 1 }, null],
    gutter: [{ kind: "gutter" }, null],
    pane: [{ kind: "pane" }, null],
    file: [{ kind: "file", path: "/pics/a.png" }, null],
    folder: [{ kind: "folder", path: "/pics", isOpenFolder: true }, null],
    "other-image": [{ kind: "other-image", path: "/old/w.png" }, null],
  };

  it.each(Object.entries(CASES))("%s", (_kind, [target, expected]) => {
    const rect = rectIn(STATE, target);
    if (expected === null || rect === null) {
      expect(rect).toBe(expected);
      return;
    }
    expect(rect.x).toBeCloseTo(expected.x, 6);
    expect(rect.y).toBeCloseTo(expected.y, 6);
    expect(rect.w).toBeCloseTo(expected.w, 6);
    expect(rect.h).toBeCloseTo(expected.h, 6);
  });

  const { calibration: _calibration, ...plain } = IMAGE;
  const uncalibrated: FigureState = { ...STATE, pool: [plain] };
  it.each<[string, FigureState, MenuTarget]>([
    ["a panel that is gone", STATE, { kind: "image", panelId: "gone" }],
    ["a text that is gone", STATE, { kind: "text", annotationId: "gone" }],
    ["a hidden panel's letter", STATE, { kind: "letter", panelId: "hidden" }],
    ["a letter while off", NO_LETTERS, { kind: "letter", panelId: "image" }],
    [
      "a scale bar that isn't drawn",
      uncalibrated,
      { kind: "scalebar", annotationId: "bar" },
    ],
  ])("is null for %s", (_name, state, target) => {
    expect(rectIn(state, target)).toBeNull();
  });
});
