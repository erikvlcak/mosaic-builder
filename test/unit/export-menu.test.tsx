// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import {
  act,
  cleanup,
  render,
  screen,
  fireEvent,
} from "@testing-library/react";
import { ExportMenu } from "../../src/renderer/components/Toolbar/ExportMenu";
import { useFocusOrigin } from "../../src/renderer/interaction/key-owner";
import type { ImagePoolItem } from "../../src/renderer/model/pool";
import {
  DEFAULT_EXPORT_SETTINGS,
  exportOptions,
} from "../../src/renderer/export/export-options";

type MenuProps = React.ComponentProps<typeof ExportMenu>;

const EIGHT_BIT: ImagePoolItem = {
  id: "a",
  filename: "a.tif",
  filePath: "/a.tif",
  mime: "image/tiff",
  width: 100,
  height: 100,
  bitDepth: 8,
};
const SIXTEEN_BIT: ImagePoolItem = { ...EIGHT_BIT, id: "b", bitDepth: 16 };

function renderMenu(
  scale = 1,
  overrides: Partial<React.ComponentProps<typeof ExportMenu>> = {},
  placed = [EIGHT_BIT, SIXTEEN_BIT],
) {
  const settings = overrides.settings ?? DEFAULT_EXPORT_SETTINGS;
  const canvas = { widthPx: 800, heightPx: 600 };
  render(
    <ExportMenu
      options={exportOptions(canvas, placed, scale, settings)}
      status={{ kind: "idle" }}
      settings={settings}
      onSettingsChange={vi.fn()}
      onExport={vi.fn()}
      onCancel={vi.fn()}
      {...overrides}
    />,
  );
}

/** Opens the menu and one of its formats. */
function expand(format: "png" | "jpeg" | "tiff") {
  fireEvent.click(screen.getByTestId("export-menu-toggle"));
  fireEvent.click(screen.getByTestId(`export-${format}-btn`));
}

const radio = (name: string | RegExp) =>
  screen.getByRole<HTMLInputElement>("radio", { name });

describe("ExportMenu", () => {
  it("is as high as the window has room for", () => {
    renderMenu();
    fireEvent.click(screen.getByTestId("export-menu-toggle"));
    const menu = screen.getByRole("dialog", { name: "Export" });
    expect(menu.style.maxHeight).toBe(`${window.innerHeight - 12}px`);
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

  it("says nothing about transparency on PNG, which has none (B22)", () => {
    renderMenu();
    expand("png");
    expect(
      screen.getByRole("dialog", { name: "Export" }).textContent,
    ).not.toMatch(/transparen/i);
  });

  it("exports a PDF at once, and the others from their own section", () => {
    const onExport = vi.fn();
    renderMenu(1, { onExport });
    for (const format of ["png", "jpeg", "tiff"] as const) {
      expand(format);
      expect(onExport).not.toHaveBeenCalledWith(format);
      fireEvent.click(screen.getByTestId(`export-${format}-confirm`));
      expect(screen.queryByRole("dialog")).toBeNull();
    }
    fireEvent.click(screen.getByTestId("export-menu-toggle"));
    fireEvent.click(screen.getByTestId("export-pdf-btn"));
    expect(onExport.mock.calls).toEqual([["png"], ["jpeg"], ["tiff"], ["pdf"]]);
  });

  it.each(["png", "tiff"] as const)("lets %s have 16 bits", (format) => {
    const onSettingsChange = vi.fn();
    renderMenu(1, { onSettingsChange });
    expand(format);
    expect(radio("8-bit").checked).toBe(true);
    fireEvent.click(radio("16-bit"));
    expect(onSettingsChange).toHaveBeenCalledWith({
      ...DEFAULT_EXPORT_SETTINGS,
      depth: 16,
    });
  });

  it("disables 16-bit when every placed image is 8-bit (B11)", () => {
    const settings = { ...DEFAULT_EXPORT_SETTINGS, depth: 16 } as const;
    renderMenu(1, { settings }, [EIGHT_BIT]);
    expand("tiff");
    expect(radio("16-bit").disabled).toBe(true);
    expect(radio("8-bit").checked).toBe(true);
  });

  it("offers a TIFF's full resolution with its file size, only when it is larger (B8)", () => {
    const onSettingsChange = vi.fn();
    renderMenu(100 / 3, { onSettingsChange });
    expand("tiff");
    expect(radio("18,903 × 14,177 px").checked).toBe(true);
    fireEvent.click(
      radio(/Full resolution.*26,667 × 20,000 px, about 1\.6 GB/),
    );
    expect(onSettingsChange).toHaveBeenCalledWith({
      ...DEFAULT_EXPORT_SETTINGS,
      fullTiff: true,
    });
    cleanup();
    renderMenu(4);
    expand("tiff");
    expect(screen.queryByRole("radio", { name: /Full resolution/ })).toBeNull();
  });

  it("disables full resolution over 4 GB and says why (B9)", () => {
    // 42,200 × 31,650 px × 3 bytes = 4,006,890,000.
    const settings = { ...DEFAULT_EXPORT_SETTINGS, fullTiff: true };
    renderMenu(52.75, { settings });
    expand("tiff");
    const full = radio(
      /Full resolution would be 4\.1 GB\. The limit is 4 GB\./,
    );
    expect(full.disabled).toBe(true);
    expect(radio("18,903 × 14,177 px").checked).toBe(true);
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
    expect(screen.getByTestId("export-progress").textContent).toBe(
      "Exporting TIFF… 45%",
    );
    expect(screen.queryByTestId("export-menu-toggle")).toBeNull();
    fireEvent.click(screen.getByTestId("export-cancel"));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("offers no Cancel while the save dialog is open", () => {
    renderMenu(1, {
      status: { kind: "exporting", format: "PNG", share: null },
    });
    expect(screen.getByTestId("export-progress").textContent).toBe(
      "Exporting PNG…",
    );
    expect(screen.queryByTestId("export-cancel")).toBeNull();
  });

  it("has a … where the save dialog follows, and nowhere else", () => {
    renderMenu(1);
    fireEvent.click(screen.getByTestId("export-menu-toggle"));
    const nameOf = (id: string) =>
      screen.getByTestId(id).firstChild?.textContent;
    expect(
      ["png", "jpeg", "tiff", "pdf"].map((f) => nameOf(`export-${f}-btn`)),
    ).toEqual(["PNG ▾", "JPEG ▾", "TIFF ▾", "PDF…"]);
    fireEvent.click(screen.getByTestId("export-png-btn"));
    expect(screen.getByTestId("export-png-confirm").textContent).toBe(
      "Export PNG…",
    );
  });

  describe("by keyboard (F-2.31)", () => {
    const toggle = () => screen.getByTestId("export-menu-toggle");
    const isOpen = () => screen.queryByRole("dialog") !== null;
    const press = (key: string) =>
      fireEvent.keyDown(document.activeElement!, { key });
    const focusedId = () =>
      document.activeElement?.getAttribute("data-testid") ??
      document.activeElement?.tagName;
    function openByKey() {
      act(() => toggle().focus());
      fireEvent.click(toggle());
    }

    it("the arrow keys go through what it offers", () => {
      renderMenu();
      openByKey();
      const way = ["ArrowDown", "ArrowDown", "ArrowUp", "ArrowUp"].map(
        (key) => {
          press(key);
          return focusedId();
        },
      );
      expect(way).toEqual([
        "export-png-btn",
        "export-jpeg-btn",
        "export-png-btn",
        "export-pdf-btn",
      ]);
    });

    it("Esc closes it and gives the focus back", () => {
      renderMenu();
      openByKey();
      press("ArrowDown");
      press("Escape");
      expect(isOpen()).toBe(false);
      expect(document.activeElement).toBe(toggle());
    });

    it("closes when the focus goes on to something else", () => {
      render(<button type="button">Next</button>);
      renderMenu();
      openByKey();
      press("ArrowDown");
      act(() => screen.getByText("Next").focus());
      expect(isOpen()).toBe(false);
      expect(document.activeElement).toBe(screen.getByText("Next"));
    });

    it("keeps the focus during an export and after it", () => {
      const props = {
        options: exportOptions(
          { widthPx: 800, heightPx: 600 },
          [EIGHT_BIT],
          1,
          DEFAULT_EXPORT_SETTINGS,
        ),
        settings: DEFAULT_EXPORT_SETTINGS,
        onSettingsChange: vi.fn(),
        onExport: vi.fn(),
        onCancel: vi.fn(),
      };
      const Menu = ({ status }: Pick<MenuProps, "status">) => {
        useFocusOrigin();
        return <ExportMenu {...props} status={status} />;
      };
      const { rerender } = render(<Menu status={{ kind: "idle" }} />);
      press("Tab");
      openByKey();
      press("ArrowUp");
      fireEvent.click(document.activeElement!);
      const status = { kind: "exporting", format: "PDF", share: null } as const;
      rerender(<Menu status={status} />);
      expect(focusedId()).toBe("export-progress");
      rerender(<Menu status={{ kind: "idle" }} />);
      expect(focusedId()).toBe("export-menu-toggle");
    });
  });
});
