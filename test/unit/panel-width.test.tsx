// @vitest-environment jsdom
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { App } from "../../src/renderer/App";
import { stubApi, stubBrowser } from "../helpers/app";

const platform = vi.hoisted(() => ({ isMac: false }));
vi.mock("../../src/renderer/platform/shortcuts", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  get IS_MAC() {
    return platform.isMac;
  },
}));

stubBrowser();
beforeEach(() => localStorage.clear());

const panelWidth = () =>
  screen.getByRole("complementary", { name: "Images" }).style.width;
const edge = () => screen.getByRole("separator", { name: "Panel width" });

/** Presses the edge 2 px beside its middle, and moves by each distance. */
function drag(...distances: number[]): string[] {
  const start = parseInt(panelWidth()) + 2;
  fireEvent.pointerDown(edge(), { button: 0, clientX: start });
  const widths = distances.map((distance) => {
    fireEvent.pointerMove(edge(), { clientX: start + distance });
    return panelWidth();
  });
  fireEvent.pointerUp(edge());
  return widths;
}

function startApp() {
  const chooseInMenu = stubApi({});
  render(<App />);
  return chooseInMenu;
}

describe("the width of the left panel (B5)", () => {
  it("follows its edge from 200 to 480 px, in all tabs and after a restart", async () => {
    const chooseInMenu = startApp();
    expect(panelWidth()).toBe("232px");
    expect(drag(100, 900, -900, 50)).toEqual([
      "332px",
      "480px",
      "200px",
      "282px",
    ]);
    fireEvent.pointerMove(edge(), { clientX: 400 });
    expect(panelWidth()).toBe("282px");

    await chooseInMenu("menu:new");
    expect(panelWidth()).toBe("282px");
    drag(18);
    await chooseInMenu("menu:prev-tab");
    expect(panelWidth()).toBe("300px");

    cleanup();
    startApp();
    expect(panelWidth()).toBe("300px");
  });

  it("leaves the figure its room in a narrow window, and is wide again in a wide one", () => {
    startApp();
    drag(900);
    expect(panelWidth()).toBe("480px");
    vi.stubGlobal("innerWidth", 800);
    onTestFinished(() => void vi.stubGlobal("innerWidth", 1024));
    // The style sheet shows 256 px of the 480, so the edge is there.
    fireEvent.pointerDown(edge(), { button: 0, clientX: 256 });
    fireEvent.pointerMove(edge(), { clientX: 246 });
    expect(panelWidth()).toBe("246px");
    fireEvent.pointerMove(edge(), { clientX: 700 });
    expect(panelWidth()).toBe("256px");
    fireEvent.pointerUp(edge());
  });

  it.each([
    ["a right-click", { button: 2 }, false],
    ["Ctrl+click on a Mac", { button: 0, ctrlKey: true }, true],
  ])("doesn't follow a press that opens a menu: %s", (_name, press, isMac) => {
    platform.isMac = isMac;
    onTestFinished(() => {
      platform.isMac = false;
    });
    startApp();
    fireEvent.pointerDown(edge(), { ...press, clientX: 232 });
    fireEvent.pointerMove(edge(), { clientX: 332 });
    expect(panelWidth()).toBe("232px");
  });

  it("changes with the arrow keys, which go no further", () => {
    startApp();
    const onKey = vi.fn();
    window.addEventListener("keydown", onKey);
    fireEvent.keyDown(edge(), { key: "ArrowRight" });
    expect(panelWidth()).toBe("248px");
    fireEvent.keyDown(edge(), { key: "ArrowLeft" });
    expect(panelWidth()).toBe("232px");
    window.removeEventListener("keydown", onKey);
    expect(onKey).not.toHaveBeenCalled();
  });

  it.each(["wide", "", "199", "5000"])(
    "starts at 232 px when %o is stored",
    (stored) => {
      localStorage.setItem("mosaic-panel-width", stored);
      startApp();
      expect(panelWidth()).toBe("232px");
    },
  );

  it("still changes when nothing can be stored", () => {
    for (const method of ["getItem", "setItem"] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new Error("no storage");
      });
    }
    startApp();
    drag(100);
    expect(panelWidth()).toBe("332px");
  });
});
