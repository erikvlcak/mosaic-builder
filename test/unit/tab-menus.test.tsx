// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { App } from "../../src/renderer/App";
import { initialFigureState } from "../../src/renderer/model/figure-state";
import type { DiscardChoice, MosaicApi } from "../../src/preload/api";
import { fileRow, projectOf, stubApi, stubBrowser } from "../helpers/app";
import { image } from "../helpers/figures";
import { isGray, item, menu } from "../helpers/menus";

// Read once on import, and the keys in the menu are written the Mac's way.
vi.hoisted(() =>
  Object.defineProperty(navigator, "userAgent", { value: "Macintosh" }),
);

const STATE = { ...initialFigureState(), pool: [image("img2")] };

const saveProject = vi.fn<MosaicApi["saveProject"]>();
const confirmDiscard = vi.fn<MosaicApi["confirmDiscard"]>();
const loadProject = vi.fn<MosaicApi["loadProject"]>();
let send: ReturnType<typeof stubApi>;

stubBrowser();

beforeEach(() => {
  saveProject.mockReset().mockResolvedValue({
    ok: true,
    filePath: "/figs/new.mosaic",
    version: "v1",
  });
  confirmDiscard.mockReset().mockResolvedValue("cancel");
  loadProject
    .mockReset()
    .mockResolvedValueOnce(projectOf(STATE, "/figs/a.mosaic"))
    .mockResolvedValueOnce(projectOf(STATE, "/figs/b.mosaic"));
  send = stubApi({ loadProject, saveProject, confirmDiscard });
});

const items = () => screen.getAllByRole("menuitem").map((el) => el.textContent);
/** False when the page has taken the event for itself. */
const rightClick = (el: Element) =>
  fireEvent.contextMenu(el, { button: 2, clientX: 30, clientY: 40 });
function choose(el: Element, name: string): void {
  rightClick(el);
  fireEvent.click(item(name));
}

describe("the menu of a tab", () => {
  const tab = (name: RegExp) => screen.getByRole("tab", { name });
  const tabNames = () =>
    screen.getAllByRole("tab").map((t) => t.textContent!.replace("•", ""));
  const activeTab = () =>
    screen.getByRole("tab", { selected: true }).textContent;

  /** a.mosaic with an unsaved change in the background, b.mosaic in front. */
  beforeEach(async () => {
    render(<App />);
    await send("menu:open");
    choose(fileRow("img2.png"), "Remove from project");
    await send("menu:open");
  });

  it("each tab names the part of the page with its figure", () => {
    const figures = document.querySelectorAll('[role="tabpanel"]');
    expect(Array.from(figures, (el) => el.id)).toEqual(
      screen.getAllByRole("tab").map((t) => t.getAttribute("aria-controls")),
    );
    expect(
      screen.getByRole("tabpanel", { name: /b\.mosaic/ }).style.display,
    ).toBe("flex");
  });

  it("opens without switching, with the keys on the active tab only", () => {
    expect(rightClick(tab(/a\.mosaic/))).toBe(false);
    expect(items()).toEqual(["Save", "Save As…", "Close", "Close others"]);
    expect(activeTab()).toBe("b.mosaic");
    rightClick(screen.getByLabelText("Close b.mosaic"));
    expect(items()).toEqual([
      "Save⌘S",
      "Save As…⇧⌘S",
      "Close⌘W",
      "Close others",
    ]);
  });

  it("saves the clicked tab in the background", async () => {
    choose(tab(/a\.mosaic/), "Save");
    await act(async () => {});
    expect(saveProject).toHaveBeenCalledOnce();
    expect(saveProject.mock.calls[0]![0].filePath).toBe("/figs/a.mosaic");
    expect(tabNames()).toEqual(["new.mosaic", "b.mosaic"]);
    expect(activeTab()).toBe("b.mosaic");
  });

  it("asks where to save for Save As, and for a tab without a file", async () => {
    choose(tab(/a\.mosaic/), "Save As…");
    await act(async () => {});
    fireEvent.click(screen.getByLabelText("New tab"));
    fireEvent.click(tab(/b\.mosaic/));
    choose(tab(/Untitled/), "Save");
    await act(async () => {});
    const asked = saveProject.mock.calls.map(([input]) => [
      input.defaultName,
      input.filePath,
    ]);
    expect(asked).toEqual([
      ["a.mosaic", undefined],
      ["Untitled.mosaic", undefined],
    ]);
  });

  it("closes the clicked tab, or the others", async () => {
    await send("menu:new");
    choose(tab(/b\.mosaic/), "Close");
    await act(async () => {});
    expect(tabNames()).toEqual(["a.mosaic", "Untitled"]);
    choose(tab(/a\.mosaic/), "Close others");
    await act(async () => {});
    expect(tabNames()).toEqual(["a.mosaic"]);
    expect(activeTab()).toContain("a.mosaic");
    rightClick(tab(/a\.mosaic/));
    expect(isGray(item("Close others"))).toBe(true);
  });

  it("closes when the tabs are switched, which its own keys don't do", async () => {
    rightClick(tab(/a\.mosaic/));
    fireEvent.keyDown(menu()!, { key: "Tab", ctrlKey: true });
    expect(activeTab()).toBe("b.mosaic");
    expect(menu()).not.toBeNull();
    await send("menu:next-tab");
    expect(menu()).toBeNull();
  });

  it("closes when its tab is gone", async () => {
    let answer: (choice: DiscardChoice) => void = () => {};
    confirmDiscard.mockReturnValue(new Promise((done) => (answer = done)));
    fireEvent.click(screen.getByLabelText("Close a.mosaic"));
    rightClick(tab(/a\.mosaic/));
    expect(menu()).not.toBeNull();
    await act(() => Promise.resolve(answer("discard")));
    expect(tabNames()).toEqual(["b.mosaic"]);
    expect(menu()).toBeNull();
  });
});
