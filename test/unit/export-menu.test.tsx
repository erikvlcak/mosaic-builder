// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ExportMenu } from "../../src/renderer/components/Toolbar/ExportMenu";
import {
  DEFAULT_EXPORT_SETTINGS,
  exportOptions,
} from "../../src/renderer/export/export-options";

function renderMenu(
  scale = 1,
  overrides: Partial<React.ComponentProps<typeof ExportMenu>> = {},
) {
  const settings = DEFAULT_EXPORT_SETTINGS;
  const canvas = { widthPx: 800, heightPx: 600 };
  render(
    <ExportMenu
      options={exportOptions(canvas, [], scale, settings)}
      status={{ kind: "idle" }}
      settings={settings}
      onSettingsChange={vi.fn()}
      onExport={vi.fn()}
      onCancel={vi.fn()}
      {...overrides}
    />,
  );
}

describe("ExportMenu", () => {
  it("anchors the dropdown to the right edge of the toggle to avoid right-side viewport clipping", () => {
    renderMenu();
    fireEvent.click(screen.getByTestId("export-menu-toggle"));
    const menu = screen.getByRole("menu");
    expect(menu.style.right).toBe("0px");
    expect(menu.style.left).toBe("");
    expect(menu.style.maxHeight).not.toBe("");
    expect(menu.style.overflowY).toBe("auto");
  });

  it("shows the computed PNG output dimensions at the current export scale", () => {
    renderMenu(4);
    fireEvent.click(screen.getByTestId("export-menu-toggle"));
    // 800×600 at scale 4 = 3200 × 2400 px.
    expect(screen.getByTestId("export-png-btn").textContent).toContain(
      "3,200 × 2,400 px",
    );
  });

  it("labels TIFF with its dpi and PDF with a physical size in cm", () => {
    renderMenu();
    fireEvent.click(screen.getByTestId("export-menu-toggle"));
    expect(screen.getByTestId("export-tiff-btn").textContent).toMatch(/dpi/);
    expect(screen.getByTestId("export-pdf-btn").textContent).toMatch(/cm/);
  });

  it("replaces 'transparent OK' with 'keeps transparency' on PNG", () => {
    renderMenu();
    fireEvent.click(screen.getByTestId("export-menu-toggle"));
    const png = screen.getByTestId("export-png-btn").textContent ?? "";
    expect(png).toContain("keeps transparency");
    expect(png).not.toContain("transparent OK");
  });

  it("exports the format of the clicked item", () => {
    const onExport = vi.fn();
    renderMenu(1, { onExport });
    fireEvent.click(screen.getByTestId("export-menu-toggle"));
    fireEvent.click(screen.getByTestId("export-pdf-btn"));
    expect(onExport).toHaveBeenCalledWith("pdf");
  });

  it("shows the size a large figure is scaled down to (B7)", () => {
    renderMenu(100 / 3);
    fireEvent.click(screen.getByTestId("export-menu-toggle"));
    expect(screen.getByTestId("export-png-btn").textContent).toContain(
      "18,903 × 14,177 px",
    );
    // 18,903 / 160 × 2.54
    expect(screen.getByTestId("export-pdf-btn").textContent).toContain(
      "300.1 × 225.1 cm",
    );
  });

  it("shows how far an export is, with a Cancel button (B14)", () => {
    const onCancel = vi.fn();
    const status = { kind: "exporting", format: "TIFF", share: 0.459 } as const;
    renderMenu(1, { status, onCancel });
    const toggle = screen.getByTestId<HTMLButtonElement>("export-menu-toggle");
    expect(toggle.textContent).toBe("Exporting TIFF… 45%");
    expect(toggle.disabled).toBe(true);
    fireEvent.click(screen.getByTestId("export-cancel"));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("offers no Cancel while the save dialog is open", () => {
    renderMenu(1, {
      status: { kind: "exporting", format: "PNG", share: null },
    });
    expect(screen.getByTestId("export-menu-toggle").textContent).toBe(
      "Exporting PNG…",
    );
    expect(screen.queryByTestId("export-cancel")).toBeNull();
  });
});
