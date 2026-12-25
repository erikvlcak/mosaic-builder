// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { App } from "../../src/renderer/App";
import { stubApi, stubBrowser } from "../helpers/app";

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
