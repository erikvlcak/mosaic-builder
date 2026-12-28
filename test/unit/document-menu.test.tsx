// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { App } from "../../src/renderer/App";
import { useDocumentMenu } from "../../src/renderer/hooks/useDocumentMenu";
import type { MenuTarget } from "../../src/renderer/interaction/intents";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { DEFAULT_TRANSFORM } from "../../src/renderer/model/panels";
import type { MosaicApi } from "../../src/preload/api";
import {
  fileRow,
  openInApp,
  projectOf,
  stubApi,
  stubBrowser,
  settingsOf,
} from "../helpers/app";
import { hitFigure, image, label } from "../helpers/figures";
import { chooseForPanel, item, menu as anyMenu } from "../helpers/menus";

// Read once on import: only a Mac takes Ctrl+click for a right-click.
vi.hoisted(() =>
  Object.defineProperty(navigator, "userAgent", { value: "Macintosh" }),
);

const BLANK = initialFigureState();
const [A, B, C] = BLANK.panels as [
  FigureState["panels"][number],
  FigureState["panels"][number],
  FigureState["panels"][number],
];

/**
 * Two rows and columns with 12 px gutters and margins, shown at its own size
 * at (0, 0): columns 12–394 and 406–788, rows 12–294 and 306–588. An image
 * with two labels, two empty panels, and a gap. "img2" waits under
 * "Other images".
 */
const STATE: FigureState = {
  ...BLANK,
  pool: [image("img1"), image("img2")],
  panels: [
    { ...A, imageId: "img1", transform: { ...DEFAULT_TRANSFORM, zoom: 2 } },
    B,
    C,
  ],
  annotations: [label("t1", 100, 100), label("t2", 100, 200)],
};

stubBrowser();

const openImages = vi.fn<MosaicApi["openImages"]>();
beforeEach(() => {
  openImages.mockReset().mockResolvedValue({ canceled: true });
});
const openFigure = () => openInApp(STATE, { openImages });

type Point = [clientX: number, clientY: number];
interface Press {
  button: number;
  ctrlKey?: boolean;
}
const RIGHT: Press = { button: 2 };
const CTRL_LEFT: Press = { button: 0, ctrlKey: true };

const IMAGE: Point = [300, 150];
const EMPTY: Point = [600, 20];
const LABEL_1: Point = [105, 105];
const LABEL_2: Point = [105, 205];
const GAP: Point = [600, 450];
const BESIDE: Point = [-10, -10];

const pane = () => document.querySelector<HTMLElement>(".canvas-pane")!;
const backdrop = () => screen.getAllByTestId(/^annotation-backdrop/)[0]!;
const panel = (at: string) => screen.getByTestId(`panel-${at}`);

/** `el` is the topmost element there; the menu goes by the point alone. */
function menuClick(el: HTMLElement, [x, y]: Point, press = RIGHT): void {
  const at = { clientX: x, clientY: y, ...press };
  fireEvent.pointerDown(el, at);
  fireEvent.contextMenu(el, at);
  fireEvent.pointerUp(document.body, at);
}
const beside = () => menuClick(pane(), BESIDE);
const shiftF10 = (el: Element = document.body) =>
  fireEvent.keyDown(el, { key: "F10", shiftKey: true });

const menu = () => screen.queryByRole("menu", { name: "Figure" });
const file = () => fileRow("img2.png");
const isFileSelected = () => file().getAttribute("aria-pressed") === "true";
const tool = (id: string) => screen.getByTestId(`anno-tool-${id}`);
const marked = () =>
  screen
    .getAllByTestId(/^cell-sel-/)
    .filter((cell) => cell.style.outline.includes("solid"))
    .map((cell) => cell.dataset.testid!.replace("cell-sel-", ""));
const isFraming = () => screen.queryByTestId("frame-chrome") !== null;

/** Selected panels by row and column, and annotations by id. */
function selected(): string[] {
  const panels = Array.from(
    document.querySelectorAll<HTMLElement>("[data-mode]"),
  );
  const annotations = screen.queryAllByTestId(/^anno-selection-chrome-/);
  return [...panels, ...annotations].map((el) =>
    el.dataset.testid!.replace(/^panel-|^anno-selection-chrome-/, ""),
  );
}

function selectLabels(): void {
  for (const [id, shiftKey] of [
    ["t1", false],
    ["t2", true],
  ] as const) {
    fireEvent.pointerDown(screen.getByTestId(`anno-hit-${id}`), { shiftKey });
    fireEvent.pointerUp(screen.getByTestId(`anno-hit-${id}`));
  }
}

describe("a right-click on the canvas", () => {
  beforeEach(openFigure);

  it("selects the object and nothing else", () => {
    fireEvent.click(panel("0-0"));
    menuClick(screen.getByTestId("anno-hit-t1"), LABEL_1);
    expect(selected()).toEqual(["t1"]);
    menuClick(panel("0-0"), IMAGE);
    expect(selected()).toEqual(["0-0"]);
    const letter = screen.getByTestId(`anno-hit-letter:${A.id}`);
    const { left, top } = letter.style;
    menuClick(letter, [parseFloat(left) + 2, parseFloat(top) + 2]);
    expect(selected()).toEqual([`letter:${A.id}`]);
    menuClick(screen.getByTestId("track-handle-col-0"), [400, 100]);
    expect(selected()).toEqual([]);
  });

  it("unselects a file and doesn't place it", () => {
    fireEvent.click(file());
    expect(isFileSelected()).toBe(true);
    menuClick(backdrop(), EMPTY);
    expect(isFileSelected()).toBe(false);
    expect(selected()).toEqual(["0-1"]);
    expect(file().textContent).toBe("img2.png");
  });

  it("browses on the next click after a selected image is removed", () => {
    fireEvent.click(file());
    expect(isFileSelected()).toBe(true);
    fireEvent.click(screen.getByLabelText("Remove img2.png from project"));
    fireEvent.click(screen.getByTestId("browse-zone-0-1"));
    expect(openImages).toHaveBeenCalledTimes(1);
  });

  it("on a symbol's handle is about the symbol", () => {
    menuClick(panel("0-0"), IMAGE);
    fireEvent.click(
      within(screen.getByRole("menu")).getByRole("menuitem", {
        name: "Symbol",
      }),
    );
    const handle = () => screen.getByTestId("anno-symbol-handle-rotate");
    fireEvent.pointerDown(screen.getByTestId(/^anno-hit-(?!t|letter)/));
    fireEvent.pointerUp(screen.getByTestId(/^anno-hit-(?!t|letter)/));
    const id = selected().at(-1);
    const { left, top } = handle().style;
    menuClick(handle(), [parseFloat(left) + 4, parseFloat(top) + 4]);
    expect(screen.getByRole("dialog", { name: "Symbol" })).toBeTruthy();
    expect(selected()).toEqual([id]);
  });

  it("keeps several selected labels, and only if it hits one of them", () => {
    selectLabels();
    menuClick(screen.getByTestId("anno-hit-t2"), LABEL_2);
    expect(selected()).toEqual(["t1", "t2"]);
    menuClick(panel("0-0"), IMAGE);
    expect(selected()).toEqual(["0-0"]);
  });

  it("counts a letter like any other label of a selection", () => {
    const letter = (id: string) => screen.getByTestId(`anno-hit-letter:${id}`);
    const click = (id: string) => {
      const { left, top } = letter(id).style;
      menuClick(letter(id), [parseFloat(left) + 2, parseFloat(top) + 2]);
    };
    const both = [`letter:${A.id}`, "t1"];
    fireEvent.pointerDown(screen.getByTestId("anno-hit-t1"));
    fireEvent.pointerDown(letter(A.id), { shiftKey: true });
    for (const again of [
      () => menuClick(screen.getByTestId("anno-hit-t1"), LABEL_1),
      () => click(A.id),
      () => shiftF10(),
    ]) {
      again();
      expect(anyMenu()!.getAttribute("aria-label")).toBe("Annotations");
      expect(selected()).toEqual(both);
      fireEvent.keyDown(anyMenu()!, { key: "Escape" });
    }
    click(B.id);
    expect(anyMenu()!.getAttribute("aria-label")).toBe("Letter");
    expect(selected()).toEqual([`letter:${B.id}`]);
  });

  it("keeps the Shift-clicked cells, and only if it hits one of them", () => {
    const mark = (at: string) => fireEvent.click(panel(at), { shiftKey: true });
    mark("0-0");
    mark("0-1");
    menuClick(backdrop(), EMPTY);
    expect(marked()).toEqual(["0-0", "0-1"]);
    expect(selected()).toEqual(["0-1"]);
    menuClick(backdrop(), [100, 450]);
    expect(marked()).toEqual([]);
    fireEvent.keyDown(window, { key: "Escape" });
    mark("0-0");
    menuClick(panel("0-0"), IMAGE);
    expect(marked()).toEqual([]);
  });

  it("leaves fields to the system's menu", () => {
    fireEvent.click(tool("text"));
    fireEvent.pointerDown(screen.getByTestId("annotation-layer"));
    const input = screen.getByTestId("anno-text-input");
    expect(fireEvent.contextMenu(input)).toBe(true);
    expect(tool("text").getAttribute("aria-pressed")).toBe("true");
  });

  it.each([
    ["right-click", RIGHT],
    ["Ctrl+click on a Mac", CTRL_LEFT],
  ])("%s puts a waiting tool away and places nothing", (_, press) => {
    const annotations = () => screen.getAllByTestId(/^anno-hit-(?!letter)/);
    fireEvent.click(tool("symbol"));
    menuClick(screen.getByTestId("annotation-layer"), IMAGE, press);
    expect(tool("symbol").getAttribute("aria-pressed")).toBe("false");
    expect(annotations()).toHaveLength(2);
    expect(selected()).toEqual(["0-0"]);
  });

  it.each([
    ["the tool", false],
    ["Shift and the tool", true],
  ])("adds a label being typed with %s once", (_, shiftKey) => {
    fireEvent.click(tool("text"));
    fireEvent.pointerDown(screen.getByTestId("annotation-layer"), { shiftKey });
    const input = screen.getByTestId("anno-text-input");
    act(() => input.focus());
    fireEvent.change(input, { target: { value: "abc" } });
    // On the pane's scrollbar the field keeps the focus until the menu opens.
    beside();
    expect(menu()).not.toBeNull();
    expect(screen.queryByTestId("anno-text-input")).toBeNull();
    expect(screen.getAllByTestId(/^anno-hit-(?!letter)/)).toHaveLength(3);
  });

  it("Ctrl+click on a Mac drags nothing and restores no panel", () => {
    const place = (testId: string) => screen.getByTestId(testId).style.cssText;
    const press = (testId: string, [x, y]: Point) => {
      const el = screen.getByTestId(testId);
      const at = { clientX: x, clientY: y, ...CTRL_LEFT };
      fireEvent.pointerDown(el, at);
      fireEvent.pointerMove(el, { ...at, clientX: x + 50 });
      fireEvent.pointerUp(el, { ...at, clientX: x + 50 });
      fireEvent.pointerDown(el, at);
      fireEvent.pointerUp(el, at);
    };
    const before = [place("anno-hit-t1"), place("panel-0-0")];
    press("anno-hit-t1", LABEL_1);
    press("track-handle-col-0", [400, 100]);
    press(backdrop().dataset.testid!, GAP);
    expect([place("anno-hit-t1"), place("panel-0-0")]).toEqual(before);
    expect(screen.queryByTestId("panel-1-1")).toBeNull();
    expect(selected()).toEqual([]);
  });

  it("in Frame mode changes neither the mode nor the selection", () => {
    fireEvent.doubleClick(panel("0-0"));
    expect(isFraming()).toBe(true);
    for (const press of [RIGHT, CTRL_LEFT]) {
      menuClick(backdrop(), EMPTY, press);
      expect(isFraming()).toBe(true);
      expect(selected()).toEqual(["0-0"]);
    }
  });

  it("saves what is pending as an undo step of its own", () => {
    const width = () =>
      settingsOf("Gutter").getByLabelText<HTMLInputElement>("Width");
    fireEvent.doubleClick(panel("0-0"));
    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.change(width(), { target: { value: "20" } });
    menuClick(panel("0-0"), IMAGE);
    fireEvent.change(width(), { target: { value: "30" } });
    fireEvent.click(screen.getByTestId("undo-btn"));
    expect(width().value).toBe("20");
  });

  it("closes an open export menu", () => {
    fireEvent.click(screen.getByTestId("export-menu-toggle"));
    expect(screen.getByTestId("export-pdf-btn")).toBeTruthy();
    menuClick(panel("0-0"), IMAGE);
    expect(screen.queryByTestId("export-pdf-btn")).toBeNull();
  });
});

describe("a double-click on a label", () => {
  const LETTER = `letter:${A.id}`;
  const FIGURE: FigureState = {
    ...STATE,
    pool: [
      {
        ...image("img1"),
        calibration: { unit: "um", pixelsPerUnit: 1, source: "manual" },
      },
    ],
    annotations: [
      ...STATE.annotations,
      {
        id: "ring",
        kind: "symbol",
        z: 6,
        x: 250,
        y: 200,
        symbolId: "shape-circle",
        sizePx: 40,
        rotationDeg: 0,
        style: { strokeWidthPx: 1, fillMode: "outlined" },
      },
      {
        id: "bar",
        kind: "scalebar",
        z: 7,
        panelId: A.id,
        lengthValue: 20,
        lengthUnit: "um",
      },
    ],
  };
  beforeEach(() => openInApp(FIGURE, { openImages }));

  /** All that a browser sends for one. */
  function doubleClick(id: string): void {
    const el = screen.getByTestId(`anno-hit-${id}`);
    const { left, top } = el.style;
    const at = {
      button: 0,
      clientX: parseFloat(left) + 2,
      clientY: parseFloat(top) + 2,
    };
    for (let i = 0; i < 2; i++) {
      fireEvent.pointerDown(el, at);
      fireEvent.pointerUp(el, at);
      fireEvent.click(el, at);
    }
    fireEvent.doubleClick(el, at);
  }
  const opened = () => anyMenu()?.getAttribute("aria-label");
  const focused = () => document.activeElement?.getAttribute("aria-label");

  it.each([
    ["t1", "Text", "Text"],
    [LETTER, "Letter", "Text"],
    // The shape that it has.
    ["ring", "Symbol", "Circle"],
    ["bar", "Scale bar", "Length"],
  ])("opens the window of %s in its first field", (id, name, field) => {
    doubleClick(id);
    expect(opened()).toBe(name);
    expect(selected()).toEqual([id]);
    expect(anyMenu()!.contains(document.activeElement)).toBe(true);
    expect(focused()).toBe(field);
    expect(isFraming()).toBe(false);
  });

  it.each([
    ["the label", "anno-hit-t1", 20],
    ["the label and back again", "anno-hit-t1", 1],
    ["a corner of a symbol", "anno-symbol-handle-br", 20],
    ["its rotation handle", "anno-symbol-handle-rotate", 20],
    ["a letter, which stays where it is", `anno-hit-${LETTER}`, 20],
  ])("opens nothing when its second press drags %s", (_, testId, end) => {
    fireEvent.pointerDown(screen.getByTestId("anno-hit-ring"));
    fireEvent.pointerUp(screen.getByTestId("anno-hit-ring"));
    const el = screen.getByTestId(testId);
    const x = parseFloat(el.style.left) + 2;
    const at = { button: 0, clientY: parseFloat(el.style.top) + 2 };
    for (const path of [[], [20, end]]) {
      fireEvent.pointerDown(el, { ...at, clientX: x });
      for (const dx of path) {
        fireEvent.pointerMove(el, { ...at, clientX: x + dx });
      }
      const release = { ...at, clientX: x + (path.at(-1) ?? 0) };
      fireEvent.pointerUp(el, release);
      fireEvent.click(el, release);
    }
    fireEvent.doubleClick(el, { ...at, clientX: x + end });
    expect(opened()).toBeUndefined();
    expect(isFraming()).toBe(false);

    doubleClick(LETTER);
    expect(opened()).toBe("Letter");
  });

  it("stands beside it, like that of a right-click", () => {
    const place = () => {
      const { left, top } = anyMenu()!.style;
      return [left, top];
    };
    doubleClick("t1");
    const { left, width } = screen.getByTestId("anno-hit-t1").style;
    expect(parseFloat(place()[0]!)).toBeGreaterThanOrEqual(
      parseFloat(left) + parseFloat(width),
    );
  });

  it("is for that one alone, also when several are selected", () => {
    selectLabels();
    expect(selected()).toEqual(["t1", "t2"]);
    doubleClick("t2");
    expect(opened()).toBe("Text");
    expect(selected()).toEqual(["t2"]);
  });

  it("does nothing in Frame mode, where a right-click is for the image", () => {
    fireEvent.doubleClick(panel("0-0"));
    for (const id of ["t1", LETTER]) {
      doubleClick(id);
      expect(opened()).toBeUndefined();
      expect(isFraming()).toBe(true);
      expect(selected()).toEqual(["0-0"]);
    }
    menuClick(screen.getByTestId("anno-hit-t1"), LABEL_1);
    expect(opened()).toBe("Image");
  });

  it("opens nothing in a background tab", () => {
    const hit = screen.getByTestId("anno-hit-t1");
    fireEvent.click(screen.getByLabelText("New tab"));
    fireEvent.doubleClick(hit);
    expect(anyMenu()).toBeNull();
  });

  it("is named by the hint bar once the label is selected", () => {
    const hint = () => screen.getByTestId("hint-bar").textContent;
    const click = (id: string, shiftKey = false) => {
      fireEvent.pointerDown(screen.getByTestId(`anno-hit-${id}`), { shiftKey });
      fireEvent.pointerUp(screen.getByTestId(`anno-hit-${id}`));
    };
    // The panel stays selected behind a label.
    fireEvent.click(panel("0-0"));
    click(LETTER);
    expect(hint()).toMatch(/^Double-click or right-click for its settings/);
    click("t1", true);
    expect(hint()).toMatch(/^Drag to move · Double-click or right-click/);
  });
});

describe("the window of several labels", () => {
  /** Right-clicks the first of two labels at these places. */
  async function openAt(first: Point, second: Point) {
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(320);
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(400);
    const annotations = [label("t1", ...first), label("t2", ...second)];
    await openInApp({ ...STATE, annotations });
    selectLabels();
    const [x, y] = first;
    menuClick(screen.getByTestId("anno-hit-t1"), [x + 2, y + 2]);
    const { left, top } = anyMenu()!.style;
    return [parseFloat(left), parseFloat(top)];
  }

  it("stands beside all of them", async () => {
    const [left, top] = await openAt([100, 100], [300, 200]);
    const other = screen.getByTestId("anno-hit-t2").style;
    const right = parseFloat(other.left) + parseFloat(other.width);
    expect(left).toBeGreaterThanOrEqual(right);
    expect(left).toBeLessThan(right + 20);
    expect(top).toBe(102);
  });

  // The window is 1024 × 768 px large.
  it("stands at the click when they leave no room for it", async () => {
    expect(await openAt([150, 200], [740, 560])).toEqual([152, 202]);
  });
});

describe("the menu around the figure", () => {
  beforeEach(openFigure);

  it("zooms like the View menu and adds images", () => {
    const percent = () =>
      screen.getByLabelText<HTMLInputElement>("Zoom percent").value;
    const isFit = () =>
      screen.getByTestId("zoom-fit").getAttribute("aria-pressed") === "true";
    const choose = (name: string, keys: string) => {
      beside();
      expect(item(name).textContent).toBe(name + keys);
      fireEvent.click(item(name));
      expect(menu()).toBeNull();
    };
    choose("100%", "⌘1");
    expect([percent(), isFit()]).toEqual(["100", false]);
    choose("Zoom in", "⌘+");
    expect(percent()).toBe("125");
    choose("Zoom out", "⌘−");
    expect(percent()).toBe("100");
    choose("Fit", "⌘0");
    expect(isFit()).toBe(true);
    choose("Add images…", "");
    expect(openImages).toHaveBeenCalledOnce();
  });

  it.each([
    ["an empty panel", EMPTY],
    ["the gap", GAP],
  ])("closes on a press over %s, which does nothing else", (_, [x, y]) => {
    beside();
    const at = { button: 0, clientX: x, clientY: y };
    fireEvent.pointerDown(menu()!.parentElement!, at);
    fireEvent.pointerUp(backdrop(), at);
    expect(menu()).toBeNull();
    expect(selected()).toEqual([]);
    expect(screen.queryByTestId("panel-1-1")).toBeNull();
  });

  it("moves to the next right-click", () => {
    beside();
    const at = { clientX: 40, clientY: -5, ...RIGHT };
    fireEvent.pointerDown(menu()!.parentElement!, at);
    expect(menu()).toBeNull();
    fireEvent.contextMenu(pane(), at);
    expect(menu()!.style.left).toBe("40px");
  });
});

describe("Shift+F10", () => {
  beforeEach(openFigure);

  it("opens the gray area's menu only when nothing is selected", () => {
    fireEvent.click(panel("0-0"));
    expect(shiftF10()).toBe(false);
    expect(menu()).toBeNull();
    expect(selected()).toEqual(["0-0"]);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(shiftF10()).toBe(false);
    expect(menu()).not.toBeNull();
  });

  it("does nothing in a text field or below a dialog", () => {
    expect(shiftF10(settingsOf("Gutter").getByLabelText("Width"))).toBe(true);
    chooseForPanel(panel("0-0"), "Crop…");
    expect(screen.getByText("Crop image")).toBeTruthy();
    expect(shiftF10()).toBe(true);
    expect(menu()).toBeNull();
  });

  it("closes an open export menu", () => {
    fireEvent.click(screen.getByTestId("export-menu-toggle"));
    shiftF10();
    expect(screen.queryByTestId("export-pdf-btn")).toBeNull();
  });

  it("is ignored by a background tab", () => {
    const row = file();
    fireEvent.click(row);
    fireEvent.click(screen.getByLabelText("New tab"));
    shiftF10();
    expect(menu()).not.toBeNull();
    expect(row.getAttribute("aria-pressed")).toBe("true");
  });
});

it("a project loaded into the tab closes its menu", async () => {
  const chooseInMenu = stubApi({
    loadProject: () => Promise.resolve(projectOf(STATE)),
  });
  render(<App />);
  beside();
  expect(menu()).not.toBeNull();
  await chooseInMenu("menu:open");
  expect(screen.getByTestId("anno-hit-t1")).toBeTruthy();
  expect(menu()).toBeNull();
});

describe("useDocumentMenu", () => {
  const PANE = { left: 100, top: 50, width: 300, height: 400 };

  /** The figure is shown at half its size, with its corner at (0, 0). */
  function open(
    state: FigureState,
    over: Partial<Parameters<typeof useDocumentMenu>[0]>,
  ) {
    const scroll = document.createElement("section");
    vi.spyOn(scroll, "getBoundingClientRect").mockReturnValue(
      PANE as unknown as DOMRect,
    );
    vi.spyOn(scroll, "clientWidth", "get").mockReturnValue(PANE.width);
    vi.spyOn(scroll, "clientHeight", "get").mockReturnValue(PANE.height);
    const wrapper = document.createElement("div");
    const argsFor = (now: FigureState) => ({
      scrollRef: { current: scroll },
      wrapperRef: { current: wrapper },
      figurePxPerCssPx: 2,
      state: now,
      hit: hitFigure(now),
      framedPanelId: null,
      selection: NOTHING,
      onSelect: () => {},
      onBeforeOpen: () => {},
      keysEnabled: true,
      ...over,
    });
    const hook = renderHook(
      (now: FigureState) => useDocumentMenu(argsFor(now)),
      {
        initialProps: state,
      },
    );
    return hook;
  }

  const NOTHING = {
    panelId: null,
    annotationIds: new Set<string>(),
    cells: new Set<string>(),
  };
  const both = new Set(["t1", "t2"]);
  const letter = new Set([`letter:${A.id}`]);
  const panelTarget = (
    kind: "image" | "empty-panel",
    panelId: string,
  ): MenuTarget => ({ kind, panelId });

  // Everything is selected, and each row takes away what comes first.
  it.each<[string, string | null, object, MenuTarget]>([
    ["framed image", A.id, {}, panelTarget("image", A.id)],
    [
      "selected annotations",
      null,
      {},
      { kind: "annotations", annotationIds: ["t1", "t2"] },
    ],
    [
      "selected letter",
      null,
      { annotationIds: letter },
      { kind: "letter", panelId: A.id },
    ],
    [
      "selected panel",
      null,
      { annotationIds: new Set() },
      panelTarget("image", A.id),
    ],
    [
      "first marked cell",
      null,
      { annotationIds: new Set(), panelId: null },
      panelTarget("empty-panel", C.id),
    ],
    ["pane", null, NOTHING, { kind: "pane" }],
  ])("Shift+F10 is about the %s", (_, framedPanelId, over, target) => {
    const selection = {
      panelId: A.id,
      annotationIds: both,
      cells: new Set(["1,0", "0,1"]),
      ...over,
    };
    const { result } = open(STATE, { framedPanelId, selection });
    shiftF10();
    expect(result.current.menu?.target).toEqual(target);
  });

  // Panel A's middle is (203, 153) in the figure, so (101.5, 76.5) on screen;
  // panel C's is (203, 447), panel B's (597, 153). The pane shows 100–400 and
  // 50–450.
  it.each<[string, string | null, object]>([
    ["the panel's middle", A.id, { x: 101.5, y: 76.5, fx: 203, fy: 153 }],
    ["the pane's middle", null, { x: 250, y: 250, fx: 500, fy: 500 }],
  ])("Shift+F10 opens at %s", (_, panelId, place) => {
    const { result } = open(STATE, { selection: { ...NOTHING, panelId } });
    shiftF10();
    expect(result.current.menu).toMatchObject(place);
  });

  it("opens beside what it edits, and on top of a panel", () => {
    const besideWith = (selection: object) => {
      const { result, unmount } = open(STATE, {
        selection: { ...NOTHING, ...selection },
      });
      shiftF10();
      const { beside } = result.current.menu!;
      unmount();
      return beside;
    };
    // The label is at (100, 100) in the figure.
    const beside = besideWith({ annotationIds: new Set(["t1"]) });
    expect(beside).toMatchObject({ left: 50, top: 50 });
    expect(beside!.right).toBeGreaterThan(50);
    expect(besideWith({ annotationIds: letter })).toBeDefined();
    expect(besideWith({ panelId: A.id })).toBeUndefined();
    // The second label is 50 px below the first on screen.
    const several = besideWith({ annotationIds: both })!;
    expect(several).toMatchObject({ left: 50, top: 50 });
    expect(several.bottom - beside!.bottom).toBe(50);
  });

  // At 20% the label is 7 × 3 px large, from (20, 20) on.
  it("finds a small label where a left-click selects it", () => {
    const { result } = open(STATE, { figurePxPerCssPx: 5 });
    const targetAt = (clientX: number, clientY: number) => {
      const el = document.createElement("div");
      el.addEventListener("contextmenu", (e) =>
        act(() =>
          result.current.onContextMenu(e as unknown as ReactMouseEvent),
        ),
      );
      fireEvent.contextMenu(el, { clientX, clientY });
      return result.current.menu?.target;
    };
    expect(targetAt(21, 27)).toEqual({ kind: "text", annotationId: "t1" });
    expect(targetAt(21, 29)).toEqual(panelTarget("image", A.id));
  });

  it("Shift+F10 stays inside the pane when the object is scrolled away", () => {
    const wide = {
      ...STATE,
      annotations: [label("t1", 100, 2), label("t2", 100, 2)],
    };
    const selection = { ...NOTHING, annotationIds: new Set(["t1"]) };
    const { result } = open(wide, { selection });
    shiftF10();
    expect(result.current.menu).toMatchObject({ x: 100, y: 50 });
    expect(result.current.menu!.fy).toBeLessThan(20);
  });

  it.each<[string, MenuTarget, Partial<FigureState>]>([
    ["image", panelTarget("image", A.id), { panels: [A, B, C] }],
    [
      "empty panel",
      panelTarget("empty-panel", B.id),
      { panels: [A, { ...B, hidden: true }, C] },
    ],
    ["gap", { kind: "gap", row: 1, col: 1 }, { panels: BLANK.panels }],
    ["label", { kind: "text", annotationId: "t1" }, { annotations: [] }],
    [
      "one of several labels",
      { kind: "annotations", annotationIds: ["t1", "t2"] },
      { annotations: [label("t1", 100, 100)] },
    ],
    ["letter", { kind: "letter", panelId: C.id }, { panels: [A, B] }],
    [
      "other image",
      { kind: "other-image", path: "/figs/img2.png" },
      { pool: [] },
    ],
  ])("the menu closes when its %s is gone", (_, target, change) => {
    const { result, rerender } = open(STATE, {});
    act(() => result.current.openAt(target, 10, 20));
    rerender({ ...STATE });
    expect(result.current.menu).toEqual({
      target,
      x: 10,
      y: 20,
      fx: 20,
      fy: 40,
    });
    rerender({ ...STATE, ...change });
    expect(result.current.menu).toBeNull();
  });
});
