// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PanelPropertiesForm } from "../../src/renderer/components/Properties/PanelPropertiesForm";
import type { Panel, PanelTransform } from "../../src/renderer/model/panels";

const transform: PanelTransform = {
  fit: "contain",
  panX: 0,
  panY: 0,
  zoom: 1,
  rotation: 0,
  flipH: false,
  flipV: false,
};
const panel: Panel & { transform: PanelTransform } = {
  id: "p1",
  row: 0,
  col: 0,
  rowSpan: 1,
  colSpan: 1,
  imageId: "img1",
  transform,
};

describe("PanelPropertiesForm", () => {
  it("dispatches setLetterOverride when the override field changes", async () => {
    const dispatch = vi.fn();
    render(
      <PanelPropertiesForm
        panel={panel}
        letterOverrideText={undefined}
        letterOverride={undefined}
        dispatch={dispatch}
        onCalibrate={() => {}}
        onCrop={() => {}}
        commit={{ markDirty: vi.fn(), flush: vi.fn() }}
      />,
    );
    // <TextField> is controlled — userEvent.type fights the static value prop.
    // Use fireEvent.change for a single-shot value change.
    const { fireEvent } = await import("@testing-library/react");
    fireEvent.change(screen.getByLabelText("Subpanel letter"), {
      target: { value: "A" },
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_LETTER_OVERRIDE",
      panelId: "p1",
      override: { text: "A" },
    });
  });

  it("preserves an existing style override when the text is edited", async () => {
    const dispatch = vi.fn();
    render(
      <PanelPropertiesForm
        panel={panel}
        letterOverrideText={undefined}
        letterOverride={{ style: { color: "#FF0000" } }}
        dispatch={dispatch}
        onCalibrate={() => {}}
        onCrop={() => {}}
        commit={{ markDirty: vi.fn(), flush: vi.fn() }}
      />,
    );
    const { fireEvent } = await import("@testing-library/react");
    fireEvent.change(screen.getByLabelText("Subpanel letter"), {
      target: { value: "A1" },
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_LETTER_OVERRIDE",
      panelId: "p1",
      override: { text: "A1", style: { color: "#FF0000" } },
    });
  });

  it("clears text override but keeps style override when text is emptied", async () => {
    const dispatch = vi.fn();
    render(
      <PanelPropertiesForm
        panel={panel}
        letterOverrideText="A1"
        letterOverride={{ text: "A1", style: { color: "#FF0000" } }}
        dispatch={dispatch}
        onCalibrate={() => {}}
        onCrop={() => {}}
        commit={{ markDirty: vi.fn(), flush: vi.fn() }}
      />,
    );
    const { fireEvent } = await import("@testing-library/react");
    fireEvent.change(screen.getByLabelText("Subpanel letter"), {
      target: { value: "" },
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_LETTER_OVERRIDE",
      panelId: "p1",
      override: { style: { color: "#FF0000" } },
    });
  });

  it("labels the fit options Fit / Fill / Stretch (values unchanged)", () => {
    render(
      <PanelPropertiesForm
        panel={panel}
        letterOverrideText={undefined}
        letterOverride={undefined}
        dispatch={vi.fn()}
        onCalibrate={() => {}}
        onCrop={() => {}}
        commit={{ markDirty: vi.fn(), flush: vi.fn() }}
      />,
    );
    const select = screen.getByLabelText<HTMLSelectElement>("Fit");
    const labels = Array.from(select.options).map((o) => o.textContent);
    expect(labels).toEqual(["Fit", "Fill", "Stretch"]);
    // Underlying values (state) are unchanged.
    const values = Array.from(select.options).map((o) => o.value);
    expect(values).toEqual(["contain", "cover", "stretch"]);
  });

  it("calls onCalibrate when the Calibrate button is clicked", async () => {
    const onCalibrate = vi.fn();
    render(
      <PanelPropertiesForm
        panel={panel}
        letterOverrideText={undefined}
        letterOverride={undefined}
        dispatch={vi.fn()}
        onCalibrate={onCalibrate}
        onCrop={() => {}}
        commit={{ markDirty: vi.fn(), flush: vi.fn() }}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: /calibrate/i }));
    expect(onCalibrate).toHaveBeenCalled();
  });

  it("dispatches UNPLACE_PANELS when 'Remove from panel' is clicked", async () => {
    const dispatch = vi.fn();
    const flush = vi.fn();
    render(
      <PanelPropertiesForm
        panel={panel}
        letterOverrideText={undefined}
        letterOverride={undefined}
        dispatch={dispatch}
        onCalibrate={() => {}}
        onCrop={() => {}}
        commit={{ markDirty: vi.fn(), flush }}
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: /remove from panel/i }),
    );
    expect(dispatch).toHaveBeenCalledWith({
      type: "UNPLACE_PANELS",
      panelIds: ["p1"],
    });
    expect(flush).toHaveBeenCalled();
  });
});
