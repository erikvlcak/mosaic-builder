// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  isInaccessible,
  render,
  screen,
} from "@testing-library/react";
import type { MosaicApi } from "../../src/preload/api";
import { App } from "../../src/renderer/App";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { projectOf, settingsOf, stubApi, stubBrowser } from "../helpers/app";

const BLANK = initialFigureState();
const SAVED = "New figures will start with these settings.";

const saveProject = vi.fn<MosaicApi["saveProject"]>();
let send: ReturnType<typeof stubApi>;

stubBrowser();
beforeEach(() => {
  saveProject.mockReset().mockResolvedValue({ ok: false, reason: "canceled" });
  startApp();
});

function startApp(): void {
  send = stubApi({
    saveProject,
    loadProject: () => Promise.resolve(projectOf({ ...BLANK, gutterPx: 5 })),
  });
  render(<App />);
}

const press = () => {
  settingsOf("Gutter");
  fireEvent.click(screen.getByRole("button", { name: "Use for new figures" }));
};
const width = () =>
  settingsOf("Gutter").getByLabelText<HTMLInputElement>("Width");
const type = (field: HTMLElement, value: string) =>
  fireEvent.input(field, { target: { value } });
const tabNames = () => screen.getAllByRole("tab").map((t) => t.textContent);
const undoButton = () =>
  screen
    .getAllByTestId<HTMLButtonElement>("undo-btn")
    .find((button) => !isInaccessible(button))!;
const toasts = () =>
  Array.from(document.querySelectorAll(".toast"), (toast) => [
    toast.className,
    toast.textContent,
  ]);
/** The figure of the tab in front, without what differs in every figure. */
async function figure(): Promise<Omit<FigureState, "panels" | "pool">> {
  await send("menu:save");
  const {
    panels: _,
    pool: __,
    ...rest
  } = saveProject.mock.lastCall![0].file.state;
  return rest;
}

describe("Use for new figures (B16)", () => {
  it("gives a new tab all five sections, also after a restart", async () => {
    fireEvent.click(settingsOf("Letters").getByLabelText("Show letters"));
    fireEvent.change(settingsOf("Letters").getByLabelText("Pattern"), {
      target: { value: "numeric" },
    });
    type(settingsOf("Text").getByLabelText("Size"), "20");
    type(settingsOf("Symbols").getByLabelText("Size of new symbols"), "90");
    fireEvent.click(settingsOf("Scale bars").getByLabelText("Show label"));
    type(width(), "30");
    type(settingsOf("Gutter").getByLabelText("Color hex"), "#112233");
    fireEvent.click(settingsOf("Gutter").getByLabelText("Outer gutter"));
    press();
    expect(toasts()).toEqual([["toast toast--success", `✓${SAVED}×`]]);

    const { panels: _, pool: __, ...blank } = BLANK;
    const { letters, text, symbols, scalebar } = BLANK.globalStyle;
    const expected = {
      ...blank,
      globalStyle: {
        letters: { ...letters, enabled: false },
        text: { ...text, sizePt: 20 },
        symbols: { ...symbols, newSizePx: 90 },
        scalebar: { ...scalebar, showLabel: false },
      },
      letterPattern: "numeric",
      gutterPx: 30,
      gutterColor: "#112233",
      outerGutter: false,
    };
    await send("menu:new");
    expect(await figure()).toEqual(expected);

    cleanup();
    startApp();
    expect(await figure()).toEqual(expected);
  });

  it("leaves a new figure without a change to save or to undo", async () => {
    type(width(), "30");
    press();
    await send("menu:new");
    expect(width().value).toBe("30");
    expect(tabNames()).toEqual(["Untitled•", "Untitled 2"]);
    expect(undoButton().disabled).toBe(true);
    // Still untouched, also after another render: a project opens in it, with
    // its own settings.
    settingsOf("Text");
    await send("menu:open");
    expect(tabNames()).toEqual(["Untitled•", "a.mosaic"]);
    expect(width().value).toBe("5");
  });

  it("changes no figure that is open, and none that is opened later", async () => {
    await send("menu:new");
    type(width(), "30");
    press();
    await send("menu:prev-tab");
    expect(width().value).toBe("12");
    type(settingsOf("Text").getByLabelText("Size"), "20");
    expect(width().value).toBe("12");
    await send("menu:open");
    expect(tabNames()).toEqual(["Untitled•", "Untitled 2•", "a.mosaic"]);
    expect(width().value).toBe("5");
  });

  it("is no change of the figure by itself", () => {
    press();
    expect(tabNames()).toEqual(["Untitled"]);
    expect(undoButton().disabled).toBe(true);
  });

  it("saves what a field shows that still has the caret", async () => {
    const field = width();
    act(() => field.focus());
    type(field, "30");
    press();
    await send("menu:new");
    expect(width().value).toBe("30");
  });

  it("says so when the computer doesn't store them", () => {
    settingsOf("Gutter");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("no storage");
    });
    press();
    expect(toasts()).toEqual([
      [
        "toast toast--error",
        "!The settings for new figures could not be saved.×",
      ],
    ]);
  });
});
