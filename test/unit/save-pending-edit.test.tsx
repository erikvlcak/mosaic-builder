// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { MosaicApi, SaveProjectResult } from "../../src/preload/api";
import { App } from "../../src/renderer/App";
import { initialFigureState } from "../../src/renderer/model/figure-state";
import { projectOf, settingsOf, stubApi, stubBrowser } from "../helpers/app";
import { label } from "../helpers/figures";
import { menu, openMenuOf } from "../helpers/menus";

const STATE = {
  ...initialFigureState(),
  annotations: [label("t1", 100, 100), label("t2", 100, 200)],
};
const SAVED: SaveProjectResult = {
  ok: true,
  filePath: "/figs/a.mosaic",
  version: "v1",
};

const saveProject = vi.fn<MosaicApi["saveProject"]>();
let send: ReturnType<typeof stubApi>;

stubBrowser();

beforeEach(async () => {
  saveProject.mockReset().mockResolvedValue(SAVED);
  send = stubApi({
    saveProject,
    loadProject: () => Promise.resolve(projectOf(STATE)),
    confirmDiscard: () => Promise.resolve("save"),
    requestClose: () => {},
  });
  render(<App />);
  await send("menu:open");
});

const field = () =>
  within(menu() as HTMLElement).getByLabelText<HTMLTextAreaElement>("Text", {
    selector: "textarea",
  });
const write = (text: string) =>
  fireEvent.input(field(), { target: { value: text } });
function openWindow(): void {
  openMenuOf("anno-hit-t1");
  act(() => field().focus());
}
function clear(): void {
  openWindow();
  write("");
}
/** The native dialog takes the focus from the window, not from the field. */
function loseWindowFocus(): void {
  const el = field();
  const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
  act(() => {
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  fireEvent.blur(el);
  hasFocus.mockRestore();
}

const texts = (call = 0) =>
  saveProject.mock.calls[call]![0].file.state.annotations.map((a) =>
    a.kind === "text" ? `${a.id}: ${a.text}` : a.id,
  );
const tabNames = () => screen.getAllByRole("tab").map((t) => t.textContent);
const undo = () => fireEvent.click(screen.getByTestId("undo-btn"));
const isShown = (id: string) => screen.queryByTestId(`anno-hit-${id}`) !== null;

describe("a label cleared just before a save", () => {
  it.each(["menu:save", "menu:save-as"] as const)(
    "isn't in the file of %s, waits for new words, and one Undo brings it back",
    async (command) => {
      clear();
      await send(command);
      expect(texts()).toEqual(["t2: hello"]);
      expect(tabNames()).toEqual(["a.mosaic"]);
      expect(document.activeElement).toBe(field());
      undo();
      expect(tabNames()).toEqual(["a.mosaic•"]);
      await send("menu:save");
      expect(texts(1)).toEqual(["t1: hello", "t2: hello"]);
    },
  );

  it("takes new words after a save", async () => {
    clear();
    await send("menu:save");
    write("new");
    expect(tabNames()).toEqual(["a.mosaic•"]);
    await send("menu:save");
    expect(texts(1)).toEqual(["t1: new", "t2: hello"]);
  });

  it("isn't in the file after a switch to another app", async () => {
    clear();
    loseWindowFocus();
    expect(isShown("t1")).toBe(true);
    await send("menu:save");
    expect(texts()).toEqual(["t2: hello"]);
    expect(tabNames()).toEqual(["a.mosaic"]);
  });

  it("leaves no unsaved change when its window is closed after a save", async () => {
    clear();
    await send("menu:save");
    fireEvent.keyDown(field(), { key: "Escape" });
    expect(isShown("t1")).toBe(false);
    expect(tabNames()).toEqual(["a.mosaic"]);
  });

  it("isn't in the file when its tab is saved on close", async () => {
    clear();
    const close = send("menu:close-tab");
    loseWindowFocus();
    await close;
    expect(texts()).toEqual(["t2: hello"]);
    expect(tabNames()).toEqual(["Untitled"]);
  });

  it.each(["Save", "Close", "Close others"])(
    "isn't in the file when %s is chosen for a background tab",
    async (command) => {
      clear();
      await send("menu:new");
      const [saved, front] = screen.getAllByRole("tab");
      fireEvent.contextMenu(command === "Close others" ? front! : saved!);
      fireEvent.click(
        screen.getByRole("menuitem", { name: new RegExp(`^${command}\\W*$`) }),
      );
      await act(async () => {
        await new Promise((done) => setTimeout(done, 5));
      });
      expect(texts()).toEqual(["t2: hello"]);
    },
  );

  it("still waits for new words when the save is cancelled, and one Undo brings it back", async () => {
    saveProject.mockResolvedValue({ ok: false, reason: "canceled" });
    clear();
    await send("menu:save-as");
    expect(isShown("t1")).toBe(true);
    expect(tabNames()).toEqual(["a.mosaic•"]);
    undo();
    expect(field().value).toBe("hello");
    expect(tabNames()).toEqual(["a.mosaic"]);
  });
});

describe("what counts as saved", () => {
  it("is what was written, not what was typed meanwhile", async () => {
    let finish: ((r: SaveProjectResult) => void) | undefined;
    saveProject.mockReturnValue(new Promise((done) => (finish = done)));
    openWindow();
    write("one");
    await send("menu:save");
    write("one two");
    await act(async () => {
      finish?.(SAVED);
      await Promise.resolve();
    });
    expect(texts()).toEqual(["t1: one", "t2: hello"]);
    expect(tabNames()).toEqual(["a.mosaic•"]);
    undo();
    expect(field().value).toBe("one");
    expect(tabNames()).toEqual(["a.mosaic"]);
  });
});

it("a setting of the figure still being typed is in the file, and the typing goes on", async () => {
  const size = () =>
    settingsOf("Text").getByLabelText<HTMLInputElement>("Size");
  const enter = (value: string) =>
    fireEvent.input(size(), { target: { value } });
  const savedSize = () =>
    saveProject.mock.lastCall![0].file.state.globalStyle.text.sizePt;
  const field = size();
  act(() => field.focus());
  enter("20");
  expect(tabNames()).toEqual(["a.mosaic•"]);
  await send("menu:save");
  expect(savedSize()).toBe(20);
  expect(tabNames()).toEqual(["a.mosaic"]);
  expect(document.activeElement).toBe(size());
  enter("24");
  await send("menu:save");
  expect(savedSize()).toBe(24);
});
