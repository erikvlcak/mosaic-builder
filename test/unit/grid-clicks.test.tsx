// @vitest-environment jsdom
/**
 * Clicks on empty and hidden panels and on gaps, in the real `App`. The
 * annotation layer covers all of these, so the answer to a click comes from
 * `DocumentView`, not from the element drawn there.
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import {
  initialFigureState,
  type FigureState,
} from "../../src/renderer/model/figure-state";
import type { MosaicApi } from "../../src/preload/api";
import { openInApp, stubBrowser } from "../helpers/app";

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

const open = (state: FigureState) => openInApp(state, { openImages });

/** At a point in figure px: the figure is shown at its own size, at (0, 0). */
function click(clientX: number, clientY: number, shiftKey = false): void {
  const strip = () => screen.getAllByTestId(/^annotation-backdrop/)[0]!;
  fireEvent.pointerDown(strip(), { button: 0, clientX, clientY, shiftKey });
  fireEvent.pointerUp(strip(), { button: 0, clientX, clientY, shiftKey });
}

stubBrowser();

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

describe("a drag of the view by what a click acts on", () => {
  it.each([
    ["a gap", 250, 100],
    ["an empty panel", 20, 20],
  ])("changes nothing: %s", async (_, x, y) => {
    const [a, , c, d] = UNEVEN.panels;
    await open({ ...UNEVEN, panels: [a!, c!, d!] });
    const strip = () => screen.getAllByTestId(/^annotation-backdrop/)[0]!;
    fireEvent.pointerDown(strip(), { button: 0, clientX: x, clientY: y });
    // The figure goes with the pointer, so in figure px nothing moved.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
      new DOMRect(-40, -30, 800, 600),
    );
    const up = { button: 0, clientX: x - 40, clientY: y - 30 };
    fireEvent.pointerMove(strip(), up);
    fireEvent.pointerUp(strip(), up);
    expect(screen.queryByTestId("panel-0-1")).toBeNull();
    expect(screen.getByTestId("panel-0-0").dataset.mode).toBeUndefined();
  });
});
