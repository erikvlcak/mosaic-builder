// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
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
        image={{ ...image("img1"), width: 8192 }}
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
});
