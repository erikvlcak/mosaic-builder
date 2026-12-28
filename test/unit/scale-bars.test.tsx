// @vitest-environment jsdom
import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { MosaicApi } from "../../src/preload/api";
import { unitsFor } from "../../src/renderer/components/Annotations/length-units";
import type { ScaleBarAnnotation } from "../../src/renderer/model/annotations";
import type { FigureState } from "../../src/renderer/model/figure-state";
import {
  copyWith,
  openedImage,
  openInApp,
  settled,
  stubBrowser,
} from "../helpers/app";
import { figureWithScaleBar } from "../helpers/figures";
import { menu, openMenuOf } from "../helpers/menus";

/** 160 µm wide, in the first of four panels. */
const FIGURE = figureWithScaleBar("/figs/cells.png", 800, 600);
const withLength = (lengthValue: number): FigureState => ({
  ...FIGURE,
  annotations: [
    { ...(FIGURE.annotations[0] as ScaleBarAnnotation), lengthValue },
  ],
});

const saved = vi.fn<MosaicApi["saveProject"]>();

stubBrowser();
beforeEach(() => {
  saved.mockReset();
  saved.mockResolvedValue({
    ok: true,
    filePath: "/figs/a.mosaic",
    version: "v2",
  });
});

const open = (state: FigureState): Promise<void> =>
  openInApp(state, {
    saveProject: saved,
    loadWorkingCopy: (path) =>
      Promise.resolve(
        copyWith({ ...openedImage(path), width: 800, height: 600 }),
      ),
  });

const badge = () =>
  screen.queryByRole("button", { name: "Scale bar too long" });

async function savedBars(): Promise<unknown[]> {
  fireEvent.click(screen.getByTestId("save-project"));
  await settled();
  return saved.mock.lastCall![0].file.state.annotations;
}

const barArea = (): HTMLElement =>
  screen
    .getAllByTestId(/^anno-hit-/)
    .find((area) => !area.dataset.testid!.includes("letter"))!;

function addScaleBarByMenu(): void {
  fireEvent.contextMenu(screen.getByTestId("panel-0-0"), {
    clientX: 200,
    clientY: 150,
  });
  const add = within(menu()!).getByRole("group", { name: "Add" });
  fireEvent.click(within(add).getByText("Scale bar"));
}

it("marks a panel whose scale bar is longer than its picture", async () => {
  await open(withLength(200));
  fireEvent.click(badge()!);
  expect(
    screen
      .getByRole("button", { name: "Scale bar, 200 µm" })
      .getAttribute("aria-pressed"),
  ).toBe("true");
  openMenuOf("anno-hit-bar");
  const length = screen.getByLabelText<HTMLInputElement>("Length");
  expect(length.value).toBe("200");
  fireEvent.change(length, { target: { value: "150" } });
  expect(badge()).toBeNull();
});

it("a new bar goes where STYLE says after a project is opened", async () => {
  const { globalStyle } = FIGURE;
  const scalebar = { ...globalStyle.scalebar, corner: "tr" as const };
  await open({
    ...FIGURE,
    annotations: [],
    globalStyle: { ...globalStyle, scalebar },
  });
  addScaleBarByMenu();
  const { left, top } = barArea().style;
  expect(parseFloat(left)).toBeGreaterThan(200);
  expect(parseFloat(top)).toBeLessThan(150);
  const [bar] = await savedBars();
  expect(bar).toMatchObject({ lengthValue: 50, lengthUnit: "um" });
  expect(bar).not.toHaveProperty("style");
});

it("a bar dragged to another corner has it as its own, and brought back it follows", async () => {
  await open(withLength(20));
  const at = { button: 0, pointerId: 1 };
  const drag = async (...moves: [number, number][]) => {
    const area = screen.getByTestId("anno-hit-bar");
    fireEvent.pointerDown(area, { ...at, clientX: 350, clientY: 270 });
    for (const [clientX, clientY] of moves) {
      fireEvent.pointerMove(area, { ...at, clientX, clientY });
    }
    const [clientX, clientY] = moves.at(-1)!;
    fireEvent.pointerUp(area, { ...at, clientX, clientY });
    const [bar] = (await savedBars()) as ScaleBarAnnotation[];
    return bar!.style;
  };
  // The figure's corner is the lower right one.
  expect(await drag([50, 30], [350, 260])).toBeUndefined();
  expect(await drag([50, 30])).toEqual({ corner: "tl" });
});

it("a calibration that was asked for a bar gives it a length that fits", async () => {
  const { calibration: _, ...unscaled } = FIGURE.pool[0]!;
  await open({ ...FIGURE, pool: [unscaled], annotations: [] });
  await settled();
  addScaleBarByMenu();
  const canvas = screen.getByTestId("calibration-canvas");
  fireEvent.click(canvas, { clientX: 1, clientY: 1 });
  fireEvent.click(canvas, { clientX: 15, clientY: 1 });
  fireEvent.click(screen.getByTestId("calibration-save"));
  const [bar] = (await savedBars()) as ScaleBarAnnotation[];
  expect(bar).toMatchObject({
    kind: "scalebar",
    panelId: FIGURE.panels[0]!.id,
  });
  expect(badge()).toBeNull();
});

it("the next bar is offered the length of the one before", async () => {
  await open({ ...FIGURE, annotations: [] });
  const place = (): HTMLInputElement => {
    fireEvent.click(screen.getByTestId("anno-tool-scalebar"));
    fireEvent.pointerDown(screen.getByTestId("annotation-layer"), {
      button: 0,
      clientX: 200,
      clientY: 150,
    });
    const form = screen.getByRole("dialog", { name: "New scale bar" });
    return within(form).getByLabelText("Length");
  };
  const length = place();
  fireEvent.change(length, { target: { value: "40" } });
  fireEvent.submit(length.closest("form")!);
  expect(place().value).toBe("40");
});

it.each([
  [false, "select"],
  [true, "scalebar"],
])(
  "with Shift %s, the tool after a calibration it asked for is %s",
  async (shiftKey, tool) => {
    const { calibration: _, ...unscaled } = FIGURE.pool[0]!;
    await open({ ...FIGURE, pool: [unscaled], annotations: [] });
    await settled();
    fireEvent.click(screen.getByTestId("anno-tool-scalebar"));
    fireEvent.pointerDown(screen.getByTestId("annotation-layer"), {
      button: 0,
      shiftKey,
      clientX: 200,
      clientY: 150,
    });
    const canvas = screen.getByTestId("calibration-canvas");
    fireEvent.click(canvas, { clientX: 1, clientY: 1 });
    fireEvent.click(canvas, { clientX: 15, clientY: 1 });
    fireEvent.click(screen.getByTestId("calibration-save"));
    expect(await savedBars()).toHaveLength(1);
    expect(
      screen.getByTestId("anno-tool-scalebar").getAttribute("aria-pressed"),
    ).toBe(String(tool === "scalebar"));
  },
);

it("a bar in px on an image without a scale keeps to px", async () => {
  const { calibration: _, ...unscaled } = FIGURE.pool[0]!;
  const bar = FIGURE.annotations[0] as ScaleBarAnnotation;
  await open({
    ...FIGURE,
    pool: [unscaled],
    annotations: [{ ...bar, lengthUnit: "px" }],
  });
  openMenuOf("anno-hit-bar");
  const unit = screen.getByLabelText<HTMLSelectElement>("Unit");
  expect(Array.from(unit.options, (o) => o.value)).toEqual(["px"]);
});

it("a bar keeps its unit in the list when its image has no scale any more", () => {
  const { calibration: _, ...unscaled } = FIGURE.pool[0]!;
  const units = (unit: "um" | "px") =>
    unitsFor(unscaled, unit).map(({ value }) => value);
  expect(units("um")).toEqual(["um", "px"]);
  expect(units("px")).toEqual(["px"]);
});
