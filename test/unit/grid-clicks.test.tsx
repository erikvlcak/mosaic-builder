// @vitest-environment jsdom
/**
 * Clicks on empty and hidden panels and on gaps, in the real `App`. The
 * annotation layer covers all of these, so the answer to a click comes from
 * `DocumentView`, not from the element drawn there.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { App } from "../../src/renderer/App";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import { toMosaicFile } from "../../src/renderer/model/serialize";
import type { LoadProjectResult, MosaicApi } from "../../src/preload/api";

/**
 * 2 × 2 with 12 px gutters, all around as well. The columns lie at 12–203 and
 * 215–788, the rows at 12–294 and 306–588.
 */
const UNEVEN: FigureState = {
  ...initialFigureState(),
  layout: {
    kind: "uniform",
    colWeights: [0.25, 0.75],
    rowWeights: [0.5, 0.5],
  },
};

const openImages = vi.fn<MosaicApi["openImages"]>();

async function open(state: FigureState): Promise<void> {
  const project: LoadProjectResult = {
    ok: true,
    filePath: "/figs/a.mosaic",
    file: toMosaicFile({
      state,
      canvas: { widthPx: 800, heightPx: 600, background: "#FFFFFF" },
      appVersion: "0.0.0",
    }),
    images: [],
    missing: [],
  };
  let openMenu: ((ev: "menu:open") => void) | undefined;
  const api: Partial<MosaicApi> = {
    onMenuEvent: (cb) => {
      openMenu = cb;
      return () => {};
    },
    onAppEvent: () => () => {},
    onSelectTab: () => () => {},
    syncTabs: () => {},
    loadProject: () => Promise.resolve(project),
    openImages,
  };
  vi.stubGlobal("api", api);
  render(<App />);
  await act(async () => {
    openMenu?.("menu:open");
    await new Promise((done) => setTimeout(done));
  });
}

/** At a point in figure px: the figure is shown at its own size, at (0, 0). */
function click(clientX: number, clientY: number, shiftKey = false): void {
  const strip = () => screen.getAllByTestId(/^annotation-backdrop/)[0]!;
  fireEvent.pointerDown(strip(), { button: 0, clientX, clientY, shiftKey });
  fireEvent.pointerUp(strip(), { button: 0, clientX, clientY, shiftKey });
}

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  // jsdom has no pointer events and no pointer capture.
  vi.stubGlobal("PointerEvent", MouseEvent);
  Object.assign(Element.prototype, { hasPointerCapture: () => false });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, "hasPointerCapture");
});

describe("a click on an empty panel, a hidden one or a gap", () => {
  const [a, b, c, d] = UNEVEN.panels as [
    FigureState["panels"][number],
    FigureState["panels"][number],
    FigureState["panels"][number],
    FigureState["panels"][number],
  ];

  it("restores the panel whose gap is drawn there", async () => {
    await open({ ...UNEVEN, panels: [a, c, d] });
    expect(screen.queryByTestId("panel-0-1")).toBeNull();
    click(250, 100);
    expect(screen.getByTestId("panel-0-1").style.left).toBe("215px");
    expect(screen.queryByTestId("hole-0-1")).toBeNull();
  });

  it("selects a hidden panel and restores nothing", async () => {
    await open({ ...UNEVEN, panels: [a, c, { ...d, hidden: true }] });
    click(500, 450);
    expect(screen.getByTestId("panel-1-1").dataset.mode).toBe("selected");
    expect(screen.getAllByTestId(/^panel-\d-\d$/)).toHaveLength(3);
    expect(screen.getByTestId("hole-0-1")).toBeTruthy();
  });

  it("marks empty panels for merging with Shift, their middle included", async () => {
    await open({ ...UNEVEN, panels: [a, b, c, d] });
    click(20, 20, true);
    fireEvent.click(screen.getByTestId("browse-zone-0-1"), { shiftKey: true });
    expect(screen.getByTestId("panel-0-0").dataset.mode).toBeUndefined();
    expect(openImages).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Merge (2)"));
    expect(screen.queryByTestId("panel-0-1")).toBeNull();
    expect(screen.getByTestId("panel-0-0").style.width).toBe("776px");
  });

  it("can't mark a merged panel", async () => {
    await open({ ...UNEVEN, panels: [{ ...a, colSpan: 2 }, c, d] });
    click(20, 20, true);
    expect(screen.getByTestId("merge-button").textContent).toBe("Merge");
    click(20, 580, true);
    click(780, 580, true);
    expect(screen.getByText("Merge (2)")).toBeTruthy();
  });

  it("can't mark a hidden panel", async () => {
    await open({ ...UNEVEN, panels: [a, { ...b, hidden: true }, c, d] });
    click(20, 20, true);
    click(500, 100, true);
    click(20, 580, true);
    expect(screen.getByText("Merge (2)")).toBeTruthy();
  });
});
