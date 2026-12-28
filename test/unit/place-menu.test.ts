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

  describe("beside the object it edits, 8 px away", () => {
    /** Clicked in the middle of the object. */
    const placeBeside = (left: number, top: number, w: number, h: number) =>
      placeMenu({
        x: left + w / 2,
        y: top + h / 2,
        ...menu,
        ...appWindow,
        beside: { left, top, right: left + w, bottom: top + h },
      });

    it("on its right, at the height of the click", () => {
      const at = placeBeside(400, 200, 100, 20);
      expect(at).toMatchObject({ left: 508, top: 210 });
    });

    it("else on its left", () => {
      const at = placeBeside(700, 200, 100, 20);
      expect(at).toMatchObject({ left: 452, top: 210 });
    });

    it("else below it, else above it", () => {
      expect(placeBeside(100, 200, 800, 20)).toMatchObject({
        left: 500,
        top: 228,
      });
      expect(placeBeside(100, 600, 800, 20)).toMatchObject({
        left: 500,
        top: 292,
      });
    });

    it("over it when it leaves no room", () => {
      expect(placeBeside(50, 50, 900, 600)).toMatchObject({
        left: 500,
        top: 350,
      });
    });

    // As of labels all over a figure, in a window of 1000 × 1400 px. Each has
    // room on the far side.
    it.each([
      ["right", [250, 50, 740, 1350], [255, 200], [255, 200]],
      ["left", [300, 50, 990, 1350], [980, 200], [752, 200]],
      ["lower", [50, 350, 950, 900], [500, 400], [500, 42]],
      ["upper", [50, 320, 950, 1200], [500, 850], [500, 850]],
    ] as const)(
      "not on the %s side when that is far from the click",
      (_, [left, top, right, bottom], [x, y], at) => {
        const beside = { left, top, right, bottom };
        const size = { windowWidth: 1000, windowHeight: 1400 };
        const placed = placeMenu({ x, y, ...menu, ...size, beside });
        expect([placed.left, placed.top]).toEqual(at);
      },
    );

    it("at the click when the object is scrolled away to the left", () => {
      const beside = { left: -200, top: 100, right: -100, bottom: 120 };
      expect(
        placeMenu({ x: 300, y: 110, ...menu, ...appWindow, beside }),
      ).toMatchObject({ left: 300, top: 110 });
    });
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
