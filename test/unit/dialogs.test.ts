import { describe, it, expect, vi, beforeEach } from "vitest";

interface SaveOpts {
  title?: string;
  defaultPath?: string;
  filters: { name: string; extensions: string[] }[];
}

const showSaveDialog = vi.fn();
const showOpenDialog = vi.fn();

vi.mock("electron", () => ({
  dialog: { showSaveDialog, showOpenDialog },
}));

beforeEach(() => {
  showSaveDialog.mockReset();
  showOpenDialog.mockReset();
});

function callOpts(callIndex = 0): SaveOpts {
  const args = showSaveDialog.mock.calls[callIndex];
  if (args === undefined) throw new Error("showSaveDialog not called");
  return args[0] as SaveOpts;
}

describe("pickExportPath", () => {
  it.each([
    ["png", "PNG", "PNG image", ["png"]],
    ["jpeg", "JPEG", "JPEG image", ["jpg", "jpeg"]],
    ["tiff", "TIFF", "TIFF image", ["tif", "tiff"]],
    ["pdf", "PDF", "PDF document", ["pdf"]],
  ] as const)(
    "offers only %s files",
    async (format, title, name, extensions) => {
      showSaveDialog.mockResolvedValueOnce({
        canceled: false,
        filePath: "/tmp/x",
      });
      const { pickExportPath } = await import("../../src/main/dialogs");
      const picked = await pickExportPath(format, {
        parentWindow: null,
        defaultName: "figure",
      });
      expect(picked).toEqual({ canceled: false, filePath: "/tmp/x" });
      expect(callOpts()).toEqual({
        title: `Export figure as ${title}`,
        defaultPath: "figure",
        filters: [{ name, extensions }],
      });
    },
  );

  it("propagates canceled state", async () => {
    showSaveDialog.mockResolvedValueOnce({
      canceled: true,
      filePath: undefined,
    });
    const { pickExportPath } = await import("../../src/main/dialogs");
    const r = await pickExportPath("pdf", {
      parentWindow: null,
      defaultName: "x.pdf",
    });
    expect(r.canceled).toBe(true);
  });
});

describe("pickMosaicSavePath", () => {
  it("uses .mosaic extension and the Mosaic project filter", async () => {
    showSaveDialog.mockResolvedValueOnce({
      canceled: false,
      filePath: "/tmp/figure.mosaic",
    });
    const { pickMosaicSavePath } = await import("../../src/main/dialogs");
    const r = await pickMosaicSavePath({
      parentWindow: null,
      defaultName: "figure.mosaic",
    });
    expect(r).toEqual({ canceled: false, filePath: "/tmp/figure.mosaic" });
    expect(callOpts().filters).toEqual([
      { name: "Mosaic project", extensions: ["mosaic"] },
    ]);
  });
});

describe("pickMosaicOpenPath", () => {
  it("returns the picked file path", async () => {
    showOpenDialog.mockResolvedValueOnce({
      canceled: false,
      filePaths: ["/tmp/figure.mosaic"],
    });
    const { pickMosaicOpenPath } = await import("../../src/main/dialogs");
    const r = await pickMosaicOpenPath({ parentWindow: null });
    expect(r).toEqual({ canceled: false, filePath: "/tmp/figure.mosaic" });
  });

  it("returns canceled when user dismisses the dialog", async () => {
    showOpenDialog.mockResolvedValueOnce({
      canceled: true,
      filePaths: [],
    });
    const { pickMosaicOpenPath } = await import("../../src/main/dialogs");
    const r = await pickMosaicOpenPath({ parentWindow: null });
    expect(r.canceled).toBe(true);
  });
});

describe("pickFolder", () => {
  it("asks for one folder and gives its path, or null when canceled", async () => {
    const { pickFolder } = await import("../../src/main/dialogs");
    showOpenDialog.mockResolvedValueOnce({
      canceled: false,
      filePaths: ["/lab/figure 1"],
    });
    expect(await pickFolder({ parentWindow: null })).toBe("/lab/figure 1");
    expect(showOpenDialog).toHaveBeenCalledWith({
      title: "Open folder",
      properties: ["openDirectory"],
    });

    showOpenDialog.mockResolvedValueOnce({ canceled: true, filePaths: [] });
    expect(await pickFolder({ parentWindow: null })).toBeNull();
  });
});
