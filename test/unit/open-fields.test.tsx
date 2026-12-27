// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { MosaicApi } from "../../src/preload/api";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { dropFiles, projectOf, stubApi, stubBrowser } from "../helpers/app";
import { App } from "../../src/renderer/App";
import { sendOverlay } from "../../src/renderer/export/overlay-tiles";
import { figureReducer } from "../../src/renderer/model/figure-actions";
import { image, label, placeIntoPanel } from "../helpers/figures";

vi.mock("../../src/renderer/export/overlay-tiles", () => ({
  sendOverlay: vi.fn(() => Promise.resolve()),
}));

/** 2 × 2, columns 12–394 and 406–788, rows 12–294 and 306–588. */
const FIGURE = ((): FigureState => {
  const blank = initialFigureState();
  const pool = ["a", "b"].map(image);
  const [first, second] = blank.panels;
  const start = { ...blank, pool };
  return {
    ...figureReducer(
      figureReducer(start, placeIntoPanel("a", first!.id)),
      placeIntoPanel("b", second!.id),
    ),
    annotations: [label("low", 60, 450)],
  };
})();

const saveProject = vi.fn<MosaicApi["saveProject"]>();
const loadProject = vi.fn<MosaicApi["loadProject"]>();
const confirmDiscard = vi.fn<MosaicApi["confirmDiscard"]>();
let send: ReturnType<typeof stubApi>;

stubBrowser();

beforeEach(async () => {
  loadProject.mockReset().mockResolvedValue(projectOf(FIGURE));
  vi.mocked(sendOverlay).mockClear();
  confirmDiscard.mockReset().mockResolvedValue("cancel");
  saveProject.mockReset().mockResolvedValue({
    ok: true,
    filePath: "/figs/a.mosaic",
    version: "v2",
  });
  send = stubApi({
    saveProject,
    confirmDiscard,
    loadProject,
    onExportProgress: () => () => {},
    startExport: () => Promise.resolve({ ok: true }),
    finishExport: () => Promise.resolve({ ok: false, reason: "canceled" }),
  });
  render(<App />);
  await send("menu:open");
});

const tool = (name: string) => screen.getByTestId(`anno-tool-${name}`);
const layer = () => screen.getByTestId("annotation-layer");
const field = () => screen.queryByTestId<HTMLInputElement>("anno-text-input");
const rows = () => screen.getByTestId<HTMLInputElement>("grid-rows-input");
const cols = () => screen.getByTestId<HTMLInputElement>("grid-cols-input");
const zoom = () => screen.getByTestId<HTMLInputElement>("zoom-pct-input");
const properties = () => within(screen.getByTestId("properties-panel"));
const labels = (state = figure()) =>
  state.annotations.flatMap((a) =>
    a.kind === "text" ? [`${a.text} ${a.x},${a.y}`] : [],
  );
const isDirty = () => screen.queryByTestId("doc-dirty") !== null;

/** The figure as Save writes it. */
let lastSaved: FigureState;
async function save(): Promise<FigureState> {
  await send("menu:save");
  lastSaved = saveProject.mock.lastCall![0].file.state as FigureState;
  return lastSaved;
}
const figure = () => lastSaved;

type Point = [clientX: number, clientY: number];

/** As a browser does it: the press moves the focus, and what it hit can go. */
function press(el: Element, [clientX, clientY]: Point = [0, 0], more = {}) {
  const at = { button: 0, clientX, clientY, ...more };
  fireEvent.pointerDown(el, at);
  act(() => {
    const target = el.closest<HTMLElement>("input, button, select, textarea");
    if (target?.isConnected) target.focus();
    else (document.activeElement as HTMLElement | null)?.blur();
  });
  if (!el.isConnected) return;
  fireEvent.pointerUp(el, at);
  fireEvent.click(el, at);
}
function type(el: HTMLInputElement, value: string): void {
  act(() => el.focus());
  fireEvent.input(el, { target: { value } });
}
function startLabel(text: string, at: Point = [100, 100], more = {}): void {
  press(tool("text"));
  press(layer(), at, more);
  act(() => field()!.focus());
  type(field()!, text);
}
/** Another app, or a native dialog, takes the focus of the window. */
function loseWindowFocus(): void {
  const el = document.activeElement!;
  const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
  fireEvent.blur(el);
  hasFocus.mockRestore();
}

describe("a label that is still being typed", () => {
  it("is in the file, and typing goes on after the save", async () => {
    startLabel("Control");
    expect(isDirty()).toBe(true);
    expect(labels(await save())).toContain("Control 100,100");
    expect(isDirty()).toBe(false);
    expect(document.activeElement).toBe(field());

    type(field()!, "Control group");
    expect(isDirty()).toBe(true);
    fireEvent.keyDown(field()!, { key: "Enter" });
    expect(field()).toBeNull();
    const written = labels(await save());
    expect(written).toContain("Control group 100,100");
    expect(written).toHaveLength(2);
  });

  it("isn't an edit when nothing was typed after the save", async () => {
    startLabel("Control");
    await save();
    fireEvent.keyDown(field()!, { key: "Enter" });
    expect(isDirty()).toBe(false);
  });

  it("keeps Open from loading a project over it", async () => {
    await send("menu:new");
    const [, tab] = screen.getAllByRole("tab");
    const active = () =>
      Array.from(document.querySelectorAll<HTMLElement>(".document-view")).find(
        (el) => el.style.display !== "none",
      )!;
    const inTab = within(active());
    press(inTab.getByTestId("anno-tool-text"));
    press(inTab.getByTestId("annotation-layer"), [100, 100]);
    type(inTab.getByTestId<HTMLInputElement>("anno-text-input"), "Control");
    loadProject.mockResolvedValue(projectOf(FIGURE, "/figs/b.mosaic"));
    await send("menu:open");
    expect(tab!.textContent).toBe("Untitled•");
    expect(screen.getAllByRole("tab")).toHaveLength(3);
  });

  it("makes closing the tab ask", async () => {
    startLabel("Control");
    await send("menu:close-tab");
    expect(confirmDiscard).toHaveBeenCalledOnce();
    expect(field()?.value).toBe("Control");
  });

  it("is in the exported file", async () => {
    startLabel("Control");
    await send("menu:export-png");
    const [exported] = vi.mocked(sendOverlay).mock.lastCall!;
    expect(exported.annotations).toContainEqual(
      expect.objectContaining({ text: "Control", x: 100, y: 100 }),
    );
  });

  it("stays where its field stood when a click finishes it", async () => {
    startLabel("Control", [100, 100]);
    press(layer(), [600, 420]);
    expect(field()).toBeNull();
    expect(tool("select").getAttribute("aria-pressed")).toBe("true");
    expect(labels(await save())).toContain("Control 100,100");
  });

  it("is followed by the next one with Shift", async () => {
    startLabel("Control", [100, 100], { shiftKey: true });
    press(layer(), [600, 100], { shiftKey: true });
    expect(field()?.value).toBe("");
    type(field()!, "Drug A");
    press(layer(), [100, 420], { shiftKey: true });
    type(field()!, "Drug B");
    fireEvent.keyDown(field()!, { key: "Enter" });
    expect(labels(await save())).toEqual([
      "hello 60,450",
      "Control 100,100",
      "Drug A 600,100",
      "Drug B 100,420",
    ]);
  });

  it("lets a click on another label select that one", async () => {
    startLabel("Control");
    press(screen.getByTestId("anno-hit-low"), [62, 452]);
    act(() => {
      fireEvent.keyDown(document.body, { key: "Delete" });
    });
    expect(labels(await save())).toEqual(["Control 100,100"]);
  });

  it("lets a click into the right panel reach its field", async () => {
    press(screen.getByTestId("panel-0-0"), [200, 150]);
    startLabel("Control");
    const letter = properties().getByLabelText("Subpanel letter");
    press(letter);
    expect(field()).toBeNull();
    expect(document.activeElement).toBe(letter);
    expect(letter.isConnected).toBe(true);
    expect(labels(await save())).toContain("Control 100,100");
  });

  it("takes the size that is set in the tool's form meanwhile", async () => {
    startLabel("Control");
    const size = properties().getByLabelText<HTMLInputElement>("Size (pt)");
    press(size);
    expect(field()?.value).toBe("Control");
    type(size, "24");
    fireEvent.keyDown(document.body, { key: "h" });
    press(layer(), [600, 420]);
    expect(field()).toBeNull();
    const state = await save();
    expect(state.annotations.at(-1)).toMatchObject({
      text: "Control",
      sizePt: 24,
    });
    expect(state.panels.some((p) => p.transform?.flipH)).toBe(false);
  });

  it("waits while the user is in another app", async () => {
    startLabel("Drug ");
    loseWindowFocus();
    expect(field()?.value).toBe("Drug ");
    type(field()!, "Drug A");
    fireEvent.keyDown(field()!, { key: "Enter" });
    expect(labels(await save())).toContain("Drug A 100,100");
  });

  it("is what Undo works on, not an earlier step", async () => {
    type(rows(), "3");
    fireEvent.keyDown(rows(), { key: "Enter" });
    startLabel("Contrl");
    const undoTyping = vi.fn(() => {
      type(field()!, "");
      return true;
    });
    Object.assign(document, { execCommand: undoTyping });
    await send("menu:undo");
    expect(undoTyping).toHaveBeenCalledWith("undo");
    expect(field()?.value).toBe("");
    await send("menu:undo");
    expect(field()).toBeNull();
    expect((await save()).rows).toBe(3);
    Reflect.deleteProperty(document, "execCommand");
  });
});

describe.each([
  ["Rows", rows, "rows"],
  ["Columns", cols, "cols"],
] as const)("a number that is still being typed in %s", (_, input, key) => {
  it("is in the file", async () => {
    type(input(), "3");
    expect(isDirty()).toBe(true);
    expect((await save())[key]).toBe(3);
    expect(isDirty()).toBe(false);
  });

  it("is in the exported file", async () => {
    type(input(), "3");
    await send("menu:export-png");
    const [exported] = vi.mocked(sendOverlay).mock.lastCall!;
    expect(exported.grid[key]).toBe(3);
  });

  it("is taken back by Esc and by Undo", async () => {
    type(input(), "1");
    fireEvent.keyDown(input(), { key: "Escape" });
    expect(input().value).toBe("2");
    type(input(), "1");
    await send("menu:undo");
    expect(input().value).toBe("2");
    expect(isDirty()).toBe(false);
    act(() => input().blur());
    expect(input().value).toBe("2");
  });

  it("waits while the user is in another app", async () => {
    type(input(), "1");
    loseWindowFocus();
    expect(input().value).toBe("1");
    type(input(), "10");
    act(() => input().blur());
    const state = await save();
    expect(state[key]).toBe(10);
    // A 1 in between would have taken one of them out.
    expect(state.pool).toHaveLength(2);
    expect(state.panels.filter((p) => p.imageId !== undefined)).toHaveLength(2);
  });

  it("is applied before a press on a label, which then goes along", async () => {
    const hit = () => screen.getByTestId("anno-hit-low");
    type(input(), "3");
    const at = { button: 0, clientX: 62, clientY: 452 };
    fireEvent.pointerDown(hit(), at);
    fireEvent.pointerMove(hit(), { ...at, clientX: 64 });
    fireEvent.pointerUp(hit(), { ...at, clientX: 64 });
    expect((await save())[key]).toBe(3);
    expect(labels()).toEqual(["hello 62,450"]);
  });
});

describe("a percentage that is still being typed", () => {
  it("is neither saved nor an unsaved change", async () => {
    type(zoom(), "150");
    expect(isDirty()).toBe(false);
    await send("menu:undo");
    expect(zoom().value).toBe("100");
  });
});

describe("a file that arrives while something is being edited", () => {
  const drop = () =>
    dropFiles(screen.getByTestId("panel-1-1"), ["/figs/c.png"], [600, 450]);
  const undo = () => send("menu:undo");

  it("leaves a label alone whose words were just cleared", async () => {
    press(screen.getByTestId("anno-hit-low"), [62, 452]);
    const words = () => properties().getByLabelText<HTMLInputElement>("Text");
    type(words(), "");
    await drop();
    type(words(), "Harvey 1R");
    act(() => words().blur());
    const state = await save();
    expect(labels(state)).toEqual(["Harvey 1R 60,450"]);
    expect(state.pool).toHaveLength(3);
  });

  it("doesn't split a drag into two steps", async () => {
    const hit = () => screen.getByTestId("anno-hit-low");
    const at = (clientX: number) => ({ button: 0, clientX, clientY: 452 });
    fireEvent.pointerDown(hit(), at(62));
    fireEvent.pointerMove(hit(), at(82));
    await drop();
    fireEvent.pointerMove(hit(), at(102));
    fireEvent.pointerUp(hit(), at(102));
    expect(labels(await save())).toEqual(["hello 100,450"]);
    await undo();
    const before = await save();
    expect(labels(before)).toEqual(["hello 60,450"]);
    expect(before.pool).toHaveLength(3);
    await undo();
    expect((await save()).pool).toHaveLength(2);
  });
});
