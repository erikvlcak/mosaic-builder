// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { CalibrationModal } from "../../src/renderer/components/Annotations/CalibrationModal";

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
        imageId="img1"
        imageWidth={8192}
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
});
