// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { PropertiesPanel } from "../../src/renderer/components/Properties/PropertiesPanel";
import { initialFigureState } from "../../src/renderer/model/figure-state";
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

const POOLED_STATE = {
  ...initialFigureState(),
  pool: [
    {
      id: "img1",
      filename: "a.png",
      filePath: "/x/a.png",
      mime: "image/png" as const,
      width: 10,
      height: 10,
      bitDepth: 8 as const,
    },
  ],
};

describe("PropertiesPanel routes by selection", () => {
  it("shows the overview and the STYLE pointer, with no style form, when nothing is selected and the project has images (B8)", () => {
    const state = {
      ...POOLED_STATE,
      annotations: [
        {
          id: "t1",
          kind: "text" as const,
          x: 0,
          y: 0,
          text: "hi",
          font: "Arial",
          sizePt: 12,
          bold: false,
          italic: false,
          color: "#000000",
          z: 1,
        },
      ],
    };
    render(
      <PropertiesPanel
        state={state}
        focusedPanel={undefined}
        selectedAnno={undefined}
        selectedAnnotationIds={new Set<string>()}
        onSelectionChange={vi.fn()}
        dispatch={vi.fn()}
        commit={{ markDirty: vi.fn(), flush: vi.fn() }}
        onCalibrate={() => {}}
        onCrop={() => {}}
      />,
    );
    expect(screen.getByTestId("annotation-overview")).toBeTruthy();
    expect(screen.getByTestId("style-pointer").textContent).toBe(
      "Letter and scale-bar style: STYLE ▸ Letters / Scale bar",
    );
    expect(screen.queryByText(/Subpanel letters/)).toBeNull();
    expect(screen.queryByLabelText("Size (pt)")).toBeNull();
  });

  it("says how many labels are out of view, for the figure and for a picture", () => {
    const fresh = initialFigureState();
    const panel: Panel = {
      ...fresh.panels[0]!,
      imageId: "img1",
      transform: { ...transform, crop: { x: 0, y: 0, w: 0.5, h: 1 } },
    };
    const label = {
      kind: "text" as const,
      x: 0,
      y: 0,
      text: "hi",
      font: "Arial",
      sizePt: 12,
      bold: false,
      italic: false,
      color: "#000000",
      z: 1,
      imageId: "img1",
      panelId: panel.id,
    };
    const state = {
      ...POOLED_STATE,
      panels: [panel, ...fresh.panels.slice(1)],
      annotations: [
        { ...label, id: "seen", anchor: { imgU: 0.2, imgV: 0.5 } },
        { ...label, id: "cropped", anchor: { imgU: 0.9, imgV: 0.5 } },
      ],
    };
    const onSelectionChange = vi.fn();
    const view = (focusedPanel: Panel | undefined): JSX.Element => (
      <PropertiesPanel
        state={state}
        focusedPanel={focusedPanel}
        selectedAnno={undefined}
        selectedAnnotationIds={new Set<string>()}
        onSelectionChange={onSelectionChange}
        dispatch={vi.fn()}
        commit={{ markDirty: vi.fn(), flush: vi.fn() }}
        onCalibrate={() => {}}
        onCrop={() => {}}
      />
    );
    const { rerender } = render(view(undefined));
    const note = (): string | null =>
      screen.queryByTestId("labels-out-of-view")?.textContent ?? null;
    expect(note()).toMatch(/^1 label is hidden/);
    // What can't be seen must not be deleted with the rest.
    fireEvent.click(screen.getByTestId("anno-overview-select-text"));
    expect(onSelectionChange).toHaveBeenCalledWith(new Set(["seen"]));

    rerender(view(panel));
    expect(note()).toMatch(/^1 label is hidden/);
    rerender(view(state.panels[1]));
    expect(note()).toBeNull();
  });

  it("shows the getting-started card on a fresh figure (empty pool + no annotations)", () => {
    render(
      <PropertiesPanel
        state={initialFigureState()}
        focusedPanel={undefined}
        selectedAnno={undefined}
        dispatch={vi.fn()}
        commit={{ markDirty: vi.fn(), flush: vi.fn() }}
        onCalibrate={() => {}}
        onCrop={() => {}}
      />,
    );
    expect(screen.getByTestId("getting-started")).toBeTruthy();
    expect(screen.queryByTestId("style-pointer")).toBeNull();
  });

  it("the getting-started card starts with a folder and offers to add images (B20)", () => {
    const onOpenFolder = vi.fn();
    const onAddImages = vi.fn();
    render(
      <PropertiesPanel
        state={initialFigureState()}
        focusedPanel={undefined}
        selectedAnno={undefined}
        dispatch={vi.fn()}
        commit={{ markDirty: vi.fn(), flush: vi.fn() }}
        onCalibrate={() => {}}
        onCrop={() => {}}
        onOpenFolder={onOpenFolder}
        onAddImages={onAddImages}
      />,
    );
    expect(screen.getAllByRole("listitem")[0]!.textContent).toBe(
      "Open the folder with your images.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Open folder…" }));
    expect(onOpenFolder).toHaveBeenCalledTimes(1);
    expect(onAddImages).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Add images…" }));
    expect(onAddImages).toHaveBeenCalledTimes(1);
  });

  it("titles the no-selection state 'Overview', not 'Figure defaults' (B8)", () => {
    render(
      <PropertiesPanel
        state={POOLED_STATE}
        focusedPanel={undefined}
        selectedAnno={undefined}
        dispatch={vi.fn()}
        commit={{ markDirty: vi.fn(), flush: vi.fn() }}
        onCalibrate={() => {}}
        onCrop={() => {}}
      />,
    );
    expect(screen.getByText("Overview")).toBeTruthy();
    expect(screen.queryByText("Figure defaults")).toBeNull();
  });

  it("renders TextAnnoForm when a text annotation is selected", () => {
    render(
      <PropertiesPanel
        state={initialFigureState()}
        focusedPanel={undefined}
        selectedAnno={{
          id: "t1",
          kind: "text",
          x: 0,
          y: 0,
          text: "hi",
          font: "Arial",
          sizePt: 12,
          bold: false,
          italic: false,
          color: "#000",
          z: 1,
        }}
        dispatch={vi.fn()}
        commit={{ markDirty: vi.fn(), flush: vi.fn() }}
        onCalibrate={() => {}}
        onCrop={() => {}}
      />,
    );
    expect(screen.getByLabelText("Text")).toBeTruthy();
  });

  it("renders PanelPropertiesForm when a focused image panel is given", () => {
    const focusedPanel: Panel = {
      id: "p1",
      row: 0,
      col: 0,
      rowSpan: 1,
      colSpan: 1,
      imageId: "img1",
      transform,
    };
    render(
      <PropertiesPanel
        state={initialFigureState()}
        focusedPanel={focusedPanel}
        selectedAnno={undefined}
        dispatch={vi.fn()}
        commit={{ markDirty: vi.fn(), flush: vi.fn() }}
        onCalibrate={() => {}}
        onCrop={() => {}}
      />,
    );
    expect(screen.getByLabelText("Panel letter")).toBeTruthy();
  });

  it("teaches double-click in the selected image panel's subtitle", () => {
    const focusedPanel: Panel = {
      id: "p1",
      row: 0,
      col: 0,
      rowSpan: 1,
      colSpan: 1,
      imageId: "img1",
      transform,
    };
    render(
      <PropertiesPanel
        state={initialFigureState()}
        focusedPanel={focusedPanel}
        framing="possible"
        selectedAnno={undefined}
        dispatch={vi.fn()}
        commit={{ markDirty: vi.fn(), flush: vi.fn() }}
        onCalibrate={() => {}}
        onCrop={() => {}}
      />,
    );
    expect(screen.getByText(/double-click .*pan/i)).toBeTruthy();
  });

  it("renders EmptyPanelForm with Hide + Delete for an empty focused panel", () => {
    const focusedPanel: Panel = {
      id: "p1",
      row: 0,
      col: 0,
      rowSpan: 1,
      colSpan: 1,
    };
    const dispatch = vi.fn();
    render(
      <PropertiesPanel
        state={initialFigureState()}
        focusedPanel={focusedPanel}
        selectedAnno={undefined}
        dispatch={dispatch}
        commit={{ markDirty: vi.fn(), flush: vi.fn() }}
        onCalibrate={() => {}}
        onCrop={() => {}}
      />,
    );
    const hide = screen.getByRole("button", { name: /^Hide$/ });
    expect(hide.title).toBe("Leave this panel's place blank in exports");
    const del = screen.getByRole("button", { name: /^Delete$/ });
    fireEvent.click(hide);
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_PANEL_HIDDEN",
      panelId: "p1",
      hidden: true,
    });
    fireEvent.click(del);
    expect(dispatch).toHaveBeenCalledWith({
      type: "DELETE_PANEL",
      panelId: "p1",
    });
  });

  it("renders EmptyPanelForm with Show button for a hidden focused panel", () => {
    const focusedPanel: Panel = {
      id: "p1",
      row: 0,
      col: 0,
      rowSpan: 1,
      colSpan: 1,
      hidden: true,
    };
    render(
      <PropertiesPanel
        state={initialFigureState()}
        focusedPanel={focusedPanel}
        selectedAnno={undefined}
        dispatch={vi.fn()}
        commit={{ markDirty: vi.fn(), flush: vi.fn() }}
        onCalibrate={() => {}}
        onCrop={() => {}}
      />,
    );
    const show = screen.getByRole("button", { name: /^Show$/ });
    expect(show.title).toBe(
      "Show this panel again. An empty one is a gray box in exports.",
    );
    // Its name says it all: "Show, pressed" would be the opposite.
    expect(show.hasAttribute("aria-pressed")).toBe(false);
    expect(screen.queryByRole("button", { name: /^Hide$/ })).toBeNull();
  });

  it("renders LetterAnnoForm when a letter is selected (via selectedLetterPanelId)", () => {
    const state = initialFigureState();
    const firstPanelId = state.panels[0]!.id;
    render(
      <PropertiesPanel
        state={state}
        focusedPanel={undefined}
        selectedLetterPanelId={firstPanelId}
        selectedAnno={undefined}
        dispatch={vi.fn()}
        commit={{ markDirty: vi.fn(), flush: vi.fn() }}
        onCalibrate={() => {}}
        onCrop={() => {}}
      />,
    );
    // Letter form's "Reset to global" button is unique to LetterAnnoForm.
    expect(
      screen.getByRole("button", { name: /reset to global/i }),
    ).toBeTruthy();
    // Title says "Letter" — confirms routing.
    expect(screen.getByText(/^Letter$/)).toBeTruthy();
  });

  it("the Letter form's 'Edit global letter style…' calls the opener (B9)", () => {
    const state = initialFigureState();
    const onEditGlobalLetterStyle = vi.fn();
    render(
      <PropertiesPanel
        state={state}
        focusedPanel={undefined}
        selectedLetterPanelId={state.panels[0]!.id}
        selectedAnno={undefined}
        dispatch={vi.fn()}
        commit={{ markDirty: vi.fn(), flush: vi.fn() }}
        onCalibrate={() => {}}
        onCrop={() => {}}
        onEditGlobalLetterStyle={onEditGlobalLetterStyle}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Edit global letter style…" }),
    );
    expect(onEditGlobalLetterStyle).toHaveBeenCalledTimes(1);
  });

  it("a stale letter selection falls back to the nothing-selected body (B8)", () => {
    render(
      <PropertiesPanel
        state={POOLED_STATE}
        focusedPanel={undefined}
        selectedLetterPanelId="deleted-panel"
        selectedAnno={undefined}
        dispatch={vi.fn()}
        commit={{ markDirty: vi.fn(), flush: vi.fn() }}
        onCalibrate={() => {}}
        onCrop={() => {}}
      />,
    );
    expect(screen.getByText("Overview")).toBeTruthy();
    expect(screen.getByTestId("style-pointer")).toBeTruthy();
  });
});
