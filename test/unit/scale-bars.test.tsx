// @vitest-environment jsdom
import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { MosaicApi } from "../../src/preload/api";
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
import { menu } from "../helpers/menus";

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
  // The badge selects the bar, so that its length can be changed.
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
  expect(await savedBars()).toMatchObject([
    { lengthValue: 50, lengthUnit: "um", cornerOverride: "tr" },
  ]);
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
  expect(bar).toMatchObject({ kind: "scalebar", cornerOverride: "br" });
  expect(badge()).toBeNull();
});
