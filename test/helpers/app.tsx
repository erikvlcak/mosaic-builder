import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import type { MenuEvent, MosaicApi } from "../../src/preload/api";
import { App } from "../../src/renderer/App";
import type { FigureState } from "../../src/renderer/model/figure-state";
import { toMosaicFile } from "../../src/renderer/model/serialize";
import type { LoadedProject } from "../../src/renderer/tabs/useTabs";
import { CANVAS } from "./figures";

/**
 * Stands in for what `App` needs and jsdom doesn't have, during each test of a
 * file or a `describe` block. Afterwards it undoes every stub and spy, also
 * those of the test itself.
 */
export function stubBrowser(): void {
  beforeEach(() => {
    vi.stubGlobal("ImageData", class {});
    vi.stubGlobal("createImageBitmap", () =>
      Promise.resolve({ width: 20, height: 10, close: () => {} }),
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    vi.stubGlobal(
      "PointerEvent",
      class extends MouseEvent {
        pointerId = 1;
      },
    );
    Object.assign(Element.prototype, {
      setPointerCapture: () => {},
      hasPointerCapture: () => false,
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(Element.prototype, "setPointerCapture");
    Reflect.deleteProperty(Element.prototype, "hasPointerCapture");
  });
}

/** A project file with this figure, none of its images missing. */
export function projectOf(
  state: FigureState,
  filePath = "/figs/a.mosaic",
): LoadedProject {
  return {
    ok: true,
    filePath,
    file: toMosaicFile({ state, canvas: CANVAS, appVersion: "0.0.0" }),
    images: state.pool.map(({ id, filePath, mime }) => ({
      imageId: id,
      filePath,
      mime,
    })),
    missing: [],
    folders: [],
  };
}

/**
 * Puts a `window.api` in place that can show images; `more` is what else the
 * test needs. Gives what chooses an item of the native menu and waits until
 * the app has done it. Needs `stubBrowser`, which removes the api again.
 */
export function stubApi(
  more: Partial<MosaicApi>,
): (event: MenuEvent) => Promise<void> {
  let sendMenuEvent: ((event: MenuEvent) => void) | undefined;
  const api: Partial<MosaicApi> = {
    onMenuEvent: (cb) => {
      sendMenuEvent = cb;
      return () => {};
    },
    onAppEvent: () => () => {},
    onSelectTab: () => () => {},
    syncTabs: () => {},
    loadWorkingCopy: () =>
      Promise.resolve({
        ok: true,
        copy: {
          width: 20,
          height: 10,
          rgba: new Uint8Array(800),
          stamp: { bytes: 1, mtimeMs: 1 },
        },
      }),
    ...more,
  };
  vi.stubGlobal("api", api);
  return (event) =>
    act(async () => {
      sendMenuEvent?.(event);
      await new Promise((done) => setTimeout(done, 5));
    });
}

/**
 * Renders the app and opens a project with this figure in it. The figure is
 * shown at its own size, 800 × 600 px, with its corner at (0, 0).
 */
export async function openInApp(
  state: FigureState,
  more: Partial<MosaicApi> = {},
): Promise<void> {
  const chooseInMenu = stubApi({
    loadProject: () => Promise.resolve(projectOf(state)),
    ...more,
  });
  render(<App />);
  await chooseInMenu("menu:open");
}
