// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { CalibrationModal } from "../../src/renderer/components/Annotations/CalibrationModal";
import type { Calibration, ImagePoolItem } from "../../src/renderer/model/pool";
import { image } from "../helpers/figures";

describe("CalibrationModal", () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      clearRect: vi.fn(),
      drawImage: vi.fn(),
    } as unknown as RenderingContext);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("stores pixels per µm of the original when it shows a smaller copy", () => {
    const dispatch = vi.fn();
    render(
      <CalibrationModal
        bitmap={{ width: 2048, height: 1024 } as unknown as ImageBitmap}
        image={{ ...image("img1"), width: 8192, height: 4096 }}
        onClose={vi.fn()}
        dispatch={dispatch}
      />,
    );

    // The copy is shown 480 px wide. The clicks are 72 px and 96 px apart,
    // so 120 px on screen: 120 × 8192 / 480 = 2048 px of the original.
    const canvas = screen.getByTestId("calibration-canvas");
    fireEvent.click(canvas, { clientX: 10, clientY: 20 });
    fireEvent.click(canvas, { clientX: 82, clientY: 116 });
    fireEvent.change(screen.getByTestId("calibration-length"), {
      target: { value: "200" },
    });
    fireEvent.click(screen.getByTestId("calibration-save"));

    // 2048 px over 200 µm.
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_IMAGE_CALIBRATION",
      imageId: "img1",
      calibration: {
        unit: "um",
        pixelsPerUnit: expect.closeTo(10.24, 6) as number,
        source: "manual",
      },
    });
  });

  const PRINT: Calibration = {
    unit: "um",
    pixelsPerUnit: 300 / 25_400,
    source: "tiff-meta",
  };
  const TYPED: Calibration = { unit: "um", pixelsPerUnit: 2, source: "manual" };

  it.each<[string, string, Partial<ImagePoolItem>, RegExp, number]>([
    [
      "the resolution of a file that may mean paper",
      "Use the file's scale",
      { printScale: PRINT },
      /300 pixels per inch \(84\.7 µm per pixel\)/,
      PRINT.pixelsPerUnit,
    ],
    [
      "a typed scale whose file has another size",
      "Scale is right",
      { calibration: { ...TYPED, needsCheck: true }, printScale: PRINT },
      /another size in pixels/,
      2,
    ],
  ])("takes %s with one click", (_what, button, more, text, pixelsPerUnit) => {
    const dispatch = vi.fn();
    const onCalibrated = vi.fn();
    const onClose = vi.fn();
    render(
      <CalibrationModal
        bitmap={{ width: 200, height: 100 } as unknown as ImageBitmap}
        image={{ ...image("img1"), ...more }}
        onClose={onClose}
        dispatch={dispatch}
        onCalibrated={onCalibrated}
      />,
    );
    expect(screen.getByText(text)).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: button }));
    const calibration = { unit: "um", pixelsPerUnit, source: "manual" };
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_IMAGE_CALIBRATION",
      imageId: "img1",
      calibration,
    });
    expect(onCalibrated).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("offers nothing for an image without either", () => {
    render(
      <CalibrationModal
        bitmap={{ width: 200, height: 100 } as unknown as ImageBitmap}
        image={{ ...image("img1"), calibration: TYPED }}
        onClose={vi.fn()}
        dispatch={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("calibration-offer")).toBeNull();
  });

  it("offers pixels only where they are an answer, and stores no scale then", () => {
    const calls: string[] = [];
    const modal = (more: { onUsePixels?: () => void }) => (
      <CalibrationModal
        bitmap={{ width: 200, height: 100 } as unknown as ImageBitmap}
        image={image("img1")}
        onClose={() => calls.push("closed")}
        dispatch={() => calls.push("stored")}
        {...more}
      />
    );
    const { rerender } = render(modal({}));
    expect(screen.queryByText("Use pixels instead")).toBeNull();
    rerender(modal({ onUsePixels: () => calls.push("pixels") }));
    fireEvent.click(screen.getByRole("button", { name: "Use pixels instead" }));
    expect(calls).toEqual(["pixels", "closed"]);
  });

  describe("the points", () => {
    const dispatch = vi.fn();
    const modal = (
      size: { width: number; height: number },
      copy = size,
    ): JSX.Element => (
      <CalibrationModal
        bitmap={copy as unknown as ImageBitmap}
        image={{ ...image("img1"), ...size }}
        onClose={vi.fn()}
        dispatch={dispatch}
      />
    );
    const canvas = () => screen.getByTestId("calibration-canvas");
    const click = (clientX: number, clientY: number) =>
      fireEvent.click(canvas(), { clientX, clientY });
    const point = (n: number) =>
      screen.queryByRole("button", { name: `Point ${n}` });
    const result = () => screen.getByTestId("calibration-result").textContent;
    /** Saves with 100 µm between the points. */
    const savedScale = (): number => {
      fireEvent.click(screen.getByTestId("calibration-save"));
      const [action] = dispatch.mock.lastCall as [
        { calibration: { pixelsPerUnit: number } },
      ];
      return action.calibration.pixelsPerUnit;
    };

    beforeEach(() => {
      dispatch.mockClear();
      vi.stubGlobal(
        "PointerEvent",
        class extends MouseEvent {
          pointerId = 1;
        },
      );
      Object.assign(Element.prototype, { setPointerCapture: () => {} });
    });
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it("measure along the height of a very narrow image exactly", () => {
      render(modal({ width: 45, height: 4000 }));
      // Shown 480 px high, so 432 px are 3600 px of the original.
      click(2, 20);
      click(2, 452);
      expect(result()).toBe("3600 px, 36 px per µm");
      expect(savedScale()).toBeCloseTo(36, 6);
    });

    it("are set exactly after zooming in", () => {
      render(
        modal({ width: 4800, height: 3600 }, { width: 2400, height: 1800 }),
      );
      const width = () => parseFloat(canvas().style.width);
      expect(width()).toBe(480);
      const zoomIn = screen.getByRole("button", { name: "Zoom in" });
      for (let i = 0; i < 20; i++) fireEvent.click(zoomIn);
      // A pixel of the copy is 8 px wide at most.
      expect(width()).toBe(2400 * 8);
      expect(zoomIn).toHaveProperty("disabled", true);
      click(400, 400);
      click(800, 400);
      expect(result()).toBe("100 px, 1 px per µm");
      // They stay on their spots of the picture.
      fireEvent.click(screen.getByRole("button", { name: "Fit" }));
      expect(width()).toBe(480);
      expect(result()).toBe("100 px, 1 px per µm");
    });

    it("zoom with Ctrl+scroll, and scroll without", () => {
      render(modal({ width: 960, height: 960 }));
      const width = () => parseFloat(canvas().style.width);
      const wheel = (more: object) =>
        fireEvent.wheel(canvas(), { deltaY: -100, ...more });
      expect(wheel({})).toBe(true);
      expect(width()).toBe(480);
      // Without its default, or the whole page would zoom.
      expect(wheel({ ctrlKey: true })).toBe(false);
      const step = width() / 480;
      expect(step).toBeGreaterThan(1);
      // Two that come before the window is drawn again both count.
      act(() => {
        wheel({ ctrlKey: true });
        wheel({ ctrlKey: true });
      });
      expect(width()).toBeCloseTo(480 * step ** 3, 6);
    });

    it("can be dragged and moved by the arrow keys, a pixel of the original each", () => {
      render(modal({ width: 960, height: 480 }));
      click(10, 100);
      click(110, 100);
      expect(result()).toBe("200 px, 2 px per µm");
      const at = { pointerId: 1, button: 0, clientY: 100 };
      fireEvent.pointerDown(point(2)!, { ...at, clientX: 112 });
      fireEvent.pointerMove(point(2)!, { ...at, clientX: 162 });
      fireEvent.pointerUp(point(2)!, { ...at, clientX: 162 });
      expect(result()).toBe("300 px, 3 px per µm");
      fireEvent.keyDown(point(2)!, { key: "ArrowRight" });
      expect(result()).toBe("301 px, 3.01 px per µm");
      fireEvent.keyDown(point(2)!, { key: "ArrowLeft", shiftKey: true });
      expect(result()).toBe("291 px, 2.91 px per µm");
    });

    it("don't leave the picture", () => {
      render(modal({ width: 960, height: 480 }));
      click(0, 100);
      click(480, 100);
      fireEvent.keyDown(point(2)!, { key: "ArrowRight" });
      fireEvent.keyDown(point(1)!, { key: "ArrowLeft" });
      expect(result()).toBe("960 px, 9.6 px per µm");
    });

    it("are gone when the file on the disk was replaced meanwhile", () => {
      const { rerender } = render(modal({ width: 800, height: 600 }));
      click(10, 100);
      click(110, 100);
      rerender(modal({ width: 400, height: 300 }));
      expect(point(1)).toBeNull();
      expect(screen.getByRole("alert").textContent).toMatch(
        /picture has changed/,
      );
      expect(screen.getByTestId("calibration-save")).toHaveProperty(
        "disabled",
        true,
      );
    });

    it("Enter saves from the length, and presses the button that has the focus", () => {
      render(modal({ width: 960, height: 480 }));
      click(10, 100);
      click(110, 100);
      fireEvent.keyDown(screen.getByRole("button", { name: "Zoom in" }), {
        key: "Enter",
      });
      expect(dispatch).not.toHaveBeenCalled();
      fireEvent.keyDown(screen.getByTestId("calibration-length"), {
        key: "Enter",
      });
      expect(dispatch).toHaveBeenCalledTimes(1);
    });
  });
});
