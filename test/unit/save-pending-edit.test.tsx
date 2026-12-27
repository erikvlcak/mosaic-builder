// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { MosaicApi, SaveProjectResult } from "../../src/preload/api";
import { App } from "../../src/renderer/App";
import { initialFigureState } from "../../src/renderer/model/figure-state";
import { projectOf, stubApi, stubBrowser } from "../helpers/app";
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

/** In the open menu, or else in Properties. */
const field = () =>
  within(menu() ?? document.body).getByLabelText<HTMLTextAreaElement>("Text", {
    selector: "textarea",
  });
const write = (text: string) =>
  fireEvent.input(field(), { target: { value: text } });
function selectLabel(): void {
  fireEvent.pointerDown(screen.getByTestId("anno-hit-t1"), { button: 0 });
  fireEvent.pointerUp(screen.getByTestId("anno-hit-t1"));
}
function clearInProperties(): void {
  selectLabel();
  field().focus();
  write("");
}
function clearInMenu(): void {
  openMenuOf("anno-hit-t1");
  act(() => field().focus());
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
  describe.each([
    ["in Properties", clearInProperties],
    ["in its menu", clearInMenu],
  ])("%s", (_, clear) => {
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
  });

  it("leaves no unsaved change when its field is left after a save", async () => {
    clearInProperties();
    await send("menu:save");
    act(() => field().blur());
    expect(isShown("t1")).toBe(false);
    expect(tabNames()).toEqual(["a.mosaic"]);
  });

  it("isn't in the file when its tab is saved on close", async () => {
    clearInProperties();
    const close = send("menu:close-tab");
    loseWindowFocus();
    await close;
    expect(texts()).toEqual(["t2: hello"]);
    expect(tabNames()).toEqual(["Untitled"]);
  });

  it.each(["Save", "Close", "Close others"])(
    "isn't in the file when %s is chosen for a background tab",
    async (command) => {
      clearInProperties();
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
    clearInProperties();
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
    selectLabel();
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
