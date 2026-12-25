// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { MosaicApi, PreviewResult } from "../../src/preload/api";
import { App } from "../../src/renderer/App";
import {
  fakeDisk,
  filePanel,
  fileRow,
  stubApi,
  stubBrowser,
} from "../helpers/app";

stubBrowser();
afterEach(() => {
  vi.useRealTimers();
});

const preview = (width: number, height: number): PreviewResult => ({
  ok: true,
  preview: { width, height, webp: new Uint8Array(1) },
});

/** The files whose large preview was asked for. */
const asked: string[] = [];

/** The app with a folder of three images, and the clock in the test's hands. */
async function showFiles(
  loadPreview: MosaicApi["loadPreview"] = () =>
    Promise.resolve(preview(1600, 1200)),
) {
  asked.length = 0;
  const disk = fakeDisk({ "/pics": ["a.png", "b.png", "c.png"] });
  const chooseInMenu = stubApi({
    ...disk.api,
    loadPreview: (path, mime, maxPx) => {
      if (maxPx > 200) asked.push(path);
      return loadPreview(path, mime, maxPx);
    },
  });
  render(<App />);
  await disk.open("/pics");
  vi.useFakeTimers();
  return { disk, chooseInMenu };
}

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const move = (to: Element, init = {}) => fireEvent.pointerMove(to, init);
const shown = () => screen.queryByRole("tooltip")?.textContent ?? null;

describe("the preview of the file under the pointer (B2)", () => {
  it("opens after 0.3 s with the full name and the original's size", async () => {
    await showFiles();
    move(fileRow("a.png"));
    await pass(299);
    expect(shown()).toBeNull();
    expect(asked).toEqual([]);
    await pass(1);
    expect(shown()).toBe("a.png1,600 × 1,200 px");
    expect(asked).toEqual(["/pics/a.png"]);
  });

  it.each<[string, () => void]>([
    ["leaves the rows", () => move(filePanel().getByText("Open folder…"))],
    [
      "leaves the panel",
      () =>
        fireEvent.pointerLeave(
          screen.getByRole("complementary", { name: "Images" }),
        ),
    ],
    ["scrolls", () => fireEvent.scroll(filePanel().getAllByRole("list")[0]!)],
    ["turns the wheel", () => fireEvent.wheel(fileRow("a.png"))],
    ["presses a key", () => fireEvent.keyDown(document.body, { key: "Shift" })],
    ["goes to another app", () => fireEvent.blur(window)],
    ["presses", () => fireEvent.pointerDown(fileRow("a.png"))],
    ["drags", () => move(fileRow("a.png"), { buttons: 1 })],
  ])("closes when the user %s, until the pointer moves", async (_, leave) => {
    await showFiles();
    move(fileRow("a.png"));
    await pass(300);
    expect(shown()).toContain("a.png");

    leave();
    expect(shown()).toBeNull();
    await pass(1000);
    expect(shown()).toBeNull();

    move(fileRow("a.png"));
    // It ends the wait as well.
    await pass(200);
    leave();
    await pass(1000);
    expect(shown()).toBeNull();

    move(fileRow("a.png"));
    await pass(300);
    expect(shown()).toContain("a.png");
  });

  it("goes on to the next file sooner, but not to those it only passes", async () => {
    await showFiles();
    move(fileRow("a.png"));
    await pass(300);
    move(fileRow("b.png"));
    await pass(30);
    move(fileRow("c.png"));
    await pass(100);
    expect(shown()).toContain("c.png");
    expect(asked).toEqual(["/pics/a.png", "/pics/c.png"]);
  });

  it("closes when the file is deleted", async () => {
    const { disk } = await showFiles();
    move(fileRow("a.png"));
    await pass(300);
    expect(shown()).toContain("a.png");
    vi.useRealTimers();
    await disk.change("/pics", ["b.png", "c.png"]);
    expect(shown()).toBeNull();
  });

  it("doesn't show in a background tab (B-keep7)", async () => {
    const { chooseInMenu } = await showFiles();
    move(fileRow("a.png"));
    await pass(300);
    expect(shown()).toContain("a.png");
    vi.useRealTimers();
    await chooseInMenu("menu:new");
    expect(shown()).toBeNull();
  });

  // At most 480 px on the longer side, and never larger than the original.
  it.each([
    [1600, 1200, 480, 360],
    [6000, 300, 480, 24],
    [300, 6000, 24, 480],
    [100, 80, 100, 80],
  ])(
    "shows an image of %i × %i at %i × %i, also while it loads",
    async (width, height, shownWidth, shownHeight) => {
      let finish: (result: PreviewResult) => void = () => {};
      await showFiles((_path, _mime, maxPx) =>
        maxPx > 200
          ? new Promise((done) => (finish = done))
          : Promise.resolve(preview(width, height)),
      );
      const size = () => {
        const picture = screen.getByRole("tooltip").querySelector("img")!;
        return [picture.width, picture.height];
      };
      move(fileRow("a.png"));
      await pass(300);
      expect(size()).toEqual([shownWidth, shownHeight]);
      finish(preview(width, height));
      await pass(0);
      expect(size()).toEqual([shownWidth, shownHeight]);
    },
  );
});

it("says why a file can't be read (B3)", async () => {
  const message = "32-bit images are not supported";
  await showFiles(() =>
    Promise.resolve({ ok: false, reason: "unreadable", message }),
  );
  move(fileRow("a.png"));
  await pass(300);
  expect(shown()).toBe(`a.png${message}`);
  expect(screen.getByRole("tooltip").querySelector("img")).toBeNull();
});
