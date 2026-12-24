import { describe, expect, it } from "vitest";
import { placeMenu } from "../../src/renderer/components/ContextMenu/place-menu";

const menu = { width: 240, height: 300 };
const appWindow = { windowWidth: 1000, windowHeight: 700 };

describe("placeMenu", () => {
  it("opens down and right of the point", () => {
    expect(placeMenu({ x: 400, y: 200, ...menu, ...appWindow })).toMatchObject({
      left: 400,
      top: 200,
    });
  });

  it("moves left and up as far as needed, 8 px from the edge", () => {
    expect(placeMenu({ x: 990, y: 690, ...menu, ...appWindow })).toMatchObject({
      left: 752,
      top: 392,
    });
    expect(placeMenu({ x: 990, y: 200, ...menu, ...appWindow })).toMatchObject({
      left: 752,
      top: 200,
    });
  });

  it("stays 8 px away from the top left corner too", () => {
    expect(placeMenu({ x: 0, y: 2, ...menu, ...appWindow })).toMatchObject({
      left: 8,
      top: 8,
    });
  });

  it("fills a window lower than the menu, which then scrolls", () => {
    expect(
      placeMenu({
        x: 290,
        y: 190,
        ...menu,
        windowWidth: 300,
        windowHeight: 200,
      }),
    ).toEqual({ left: 52, top: 8, maxHeight: 184 });
  });

  it("keeps the left edge of a menu wider than the window reachable", () => {
    expect(
      placeMenu({
        x: 100,
        y: 10,
        ...menu,
        windowWidth: 200,
        windowHeight: 700,
      }).left,
    ).toBe(8);
  });
});
