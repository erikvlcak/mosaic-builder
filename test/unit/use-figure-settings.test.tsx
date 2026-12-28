// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { App } from "../../src/renderer/App";
import { stubApi, stubBrowser } from "../helpers/app";

stubBrowser();

const SECTIONS = ["Letters", "Text", "Symbols", "Scale bars", "Gutter"];

const panel = () =>
  screen.queryByRole("complementary", { name: "Figure settings" });
const button = () => screen.getByRole("button", { name: "Figure settings" });
const inPanel = (name: string) =>
  within(panel()!).getByRole("button", { name });
const unfolded = () =>
  SECTIONS.filter(
    (name) => inPanel(name).getAttribute("aria-expanded") === "true",
  );
/** As a browser does it: the press moves the focus. */
function press(el: HTMLElement): void {
  act(() => el.focus());
  fireEvent.click(el);
}

function startApp() {
  const chooseInMenu = stubApi({});
  render(<App />);
  return chooseInMenu;
}

describe("Figure settings (B8)", () => {
  it("is closed at first, and has only Letters unfolded", () => {
    startApp();
    expect(panel()).toBeNull();
    expect(button().getAttribute("aria-pressed")).toBe("false");
    press(button());
    expect(button().getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement).toBe(button());
    expect(unfolded()).toEqual(["Letters"]);
    expect(within(panel()!).getAllByRole("group")[0]!).toBe(
      within(panel()!).getByRole("group", { name: "Letters" }),
    );
    expect(within(panel()!).queryByRole("group", { name: "Text" })).toBeNull();
  });

  it("closes with its button or its ✕, which gives the focus to the button", () => {
    startApp();
    press(button());
    press(button());
    expect(panel()).toBeNull();
    press(button());
    press(inPanel("Close figure settings"));
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(button());
  });

  it("stays open when Esc is pressed, in one of its fields too", () => {
    startApp();
    press(button());
    fireEvent.keyDown(document.body, { key: "Escape" });
    const size = within(panel()!).getByLabelText("Size");
    act(() => size.focus());
    fireEvent.keyDown(size, { key: "Escape" });
    expect(panel()).not.toBeNull();
  });

  it("stays as it was left, in all tabs and after a restart", async () => {
    const chooseInMenu = startApp();
    press(button());
    press(inPanel("Letters"));
    press(inPanel("Gutter"));
    press(inPanel("Text"));
    expect(unfolded()).toEqual(["Text", "Gutter"]);

    await chooseInMenu("menu:new");
    expect(unfolded()).toEqual(["Text", "Gutter"]);
    press(inPanel("Text"));
    await chooseInMenu("menu:prev-tab");
    expect(unfolded()).toEqual(["Gutter"]);

    cleanup();
    const chooseAgain = startApp();
    expect(unfolded()).toEqual(["Gutter"]);
    press(inPanel("Close figure settings"));
    await chooseAgain("menu:new");
    expect(panel()).toBeNull();

    cleanup();
    startApp();
    expect(panel()).toBeNull();
    press(button());
    expect(unfolded()).toEqual(["Gutter"]);
  });

  it.each([
    "open",
    "true",
    "[]",
    '{"isOpen":true}',
    '{"isOpen":"yes","unfolded":["text"]}',
    '{"isOpen":true,"unfolded":"text"}',
    '{"isOpen":true,"unfolded":["text","panels"]}',
  ])("starts as at first when %s is stored", (stored) => {
    localStorage.setItem("mosaic-figure-settings", stored);
    startApp();
    expect(panel()).toBeNull();
    press(button());
    expect(unfolded()).toEqual(["Letters"]);
  });

  it("still opens when nothing can be stored", () => {
    for (const method of ["getItem", "setItem"] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new Error("no storage");
      });
    }
    startApp();
    press(button());
    expect(unfolded()).toEqual(["Letters"]);
  });
});
