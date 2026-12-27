// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CropImageModal } from "../../src/renderer/components/Modals/CropImageModal";
import { setPanelCrop } from "../../src/renderer/model/figure-actions";
import {
  DEFAULT_TRANSFORM,
  type PanelCrop,
  type PanelTransform,
} from "../../src/renderer/model/panels";
import { stubBrowser } from "../helpers/app";

stubBrowser();

interface Painted {
  canvas: HTMLCanvasElement;
  call: string;
  args: unknown[];
}
let painted: Painted[];

beforeEach(() => {
  painted = [];
  const contextOf = (canvas: HTMLCanvasElement): object =>
    new Proxy(
      {},
      {
        get:
          (_, call: string) =>
          (...args: unknown[]) =>
            painted.push({ canvas, call, args }),
        set: (_, name: string, value: unknown) =>
          painted.push({ canvas, call: name, args: [value] }) > 0,
      },
    );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    function (this: HTMLCanvasElement) {
      return contextOf(this) as RenderingContext;
    },
  );
});

/** Gives what Apply set, once it is pressed. */
function open({
  image = { width: 800, height: 600 },
  transform = {},
  panel = { w: 380, h: 280 },
}: {
  image?: { width: number; height: number };
  transform?: Partial<PanelTransform>;
  panel?: { w: number; h: number };
} = {}) {
  const dispatch = vi.fn();
  const t = { ...DEFAULT_TRANSFORM, ...transform };
  render(
    <CropImageModal
      panelId="p"
      bitmap={image as ImageBitmap}
      image={image}
      transform={t}
      panel={panel}
      gutterColor="#123456"
      transformWith={(crop) => ({ ...t, crop, panX: 7 })}
      onClose={() => {}}
      dispatch={dispatch}
    />,
  );
  return (): PanelCrop | null => {
    fireEvent.click(screen.getByTestId("crop-apply"));
    const action = dispatch.mock.calls[0]![0] as ReturnType<
      typeof setPanelCrop
    >;
    if (action.type !== "SET_PANEL_CROP") throw new Error(action.type);
    return action.crop;
  };
}

const choose = (aspect: string): void => {
  fireEvent.change(screen.getByTestId("crop-aspect"), {
    target: { value: aspect },
  });
};

describe("the window Crop image", () => {
  it.each([
    ["1:1", 600, 600],
    ["16:9", 800, 450],
  ])("cuts %s out of 800 × 600 px", (aspect, width, height) => {
    const apply = open();
    choose(aspect);
    const crop = apply()!;
    expect(crop.w * 800).toBeCloseTo(width, 6);
    expect(crop.h * 600).toBeCloseTo(height, 6);
  });

  it("leaves a picture of 4 : 3 whole at 4 : 3", () => {
    const apply = open();
    choose("4:3");
    expect(apply()).toBeNull();
  });

  it.each([0, 90, 180, 270] as const)(
    "gives a picture turned by %i° the panel's shape as it is seen",
    (rotation) => {
      const image = { width: 1000, height: 800 };
      const panel = { w: 776, h: 282 };
      const apply = open({ image, panel, transform: { rotation } });
      choose("match");
      const crop = apply()!;
      const [w, h] = [crop.w * image.width, crop.h * image.height];
      const seen = rotation % 180 === 0 ? w / h : h / w;
      expect(seen).toBeCloseTo(panel.w / panel.h, 6);
    },
  );

  it("cuts on the side where the picture is seen", () => {
    const apply = open({ transform: { flipH: true } });
    // Shown at half its size, as in a small app window.
    const picture = screen.getByTestId("crop-canvas-wrapper");
    picture.getBoundingClientRect = () => new DOMRect(0, 0, 200, 150);
    const handle = screen.getByTestId("crop-handle-w");
    fireEvent.pointerDown(handle, { clientX: 0, clientY: 75 });
    fireEvent.pointerMove(handle, { clientX: 50, clientY: 75 });
    fireEvent.pointerUp(handle, { clientX: 50, clientY: 75 });
    expect(apply()).toEqual({ x: 0, y: 0, w: 0.75, h: 1 });
  });

  it("previews the panel: its shape, its color and what Apply would show", () => {
    open({ panel: { w: 188, h: 576 } });
    const preview = screen.getByTestId<HTMLCanvasElement>("crop-preview");
    expect(preview.width / preview.height).toBeCloseTo(188 / 576, 1);
    const calls = painted.filter(({ canvas }) => canvas === preview);
    const argsOf = (name: string) =>
      calls.filter(({ call }) => call === name).map(({ args }) => args);
    expect(argsOf("fillStyle")).toEqual([["#123456"]]);
    // The offset that the reducer would give the picture.
    expect(argsOf("translate")).toContainEqual([7, 0]);
  });
});
