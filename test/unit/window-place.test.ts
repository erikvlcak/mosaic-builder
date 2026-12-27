import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  readPlace,
  savePlace,
  withinScreens,
} from "../../src/main/window-place";
import { tempDir } from "../helpers/temp-dir";

const at = tempDir("window-place");

describe("the window's place on the disk", () => {
  const PLACE = { x: 40, y: 60, width: 900, height: 700, isMaximized: true };

  it("comes back as it was", () => {
    savePlace(at("window.json"), PLACE);
    expect(readPlace(at("window.json"))).toEqual(PLACE);
  });

  it.each([
    ["no file", null],
    ["no JSON", "{"],
    ["another shape", '{"x":1,"y":2,"width":"900","height":700}'],
    ["no size", '{"x":1,"y":2,"width":0,"height":700,"isMaximized":false}'],
  ])("is unknown with %s", (_which, content) => {
    if (content !== null) writeFileSync(at("bad.json"), content);
    expect(readPlace(at("bad.json"))).toBeNull();
  });
});

describe("withinScreens", () => {
  const MAIN = { x: 0, y: 25, width: 1440, height: 875 };
  const RIGHT = { x: 1440, y: 0, width: 1920, height: 1080 };

  it("leaves a window alone that can be seen, also in part", () => {
    const place = { x: 1500, y: 100, width: 900, height: 700 };
    expect(withinScreens(place, [MAIN, RIGHT])).toEqual(place);
    const inPart = { x: 1300, y: 500, width: 900, height: 700 };
    expect(withinScreens(inPart, [MAIN])).toEqual(inPart);
  });

  it("gives only the size when its screen is gone", () => {
    const place = { x: 1500, y: 100, width: 900, height: 700 };
    expect(withinScreens(place, [MAIN])).toEqual({ width: 900, height: 700 });
  });

  it("doesn't leave a title bar out of reach", () => {
    const above = { x: 100, y: -200, width: 900, height: 700 };
    expect(withinScreens(above, [MAIN])).toEqual({ width: 900, height: 700 });
  });

  it("makes a window fit the screen it is on", () => {
    const place = { x: 1440, y: 0, width: 1920, height: 1080 };
    expect(withinScreens(place, [MAIN])).toEqual({ width: 1440, height: 875 });
    const wide = { x: 0, y: 25, width: 1920, height: 875 };
    expect(withinScreens(wide, [MAIN])).toEqual({ ...wide, width: 1440 });
  });
});
