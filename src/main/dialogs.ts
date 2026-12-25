import { dialog, type BrowserWindow } from "electron";
import type { ExportFormat } from "../preload/api";
import { EXPORT_EXTENSIONS } from "./export/exports";

export interface PickPathInput {
  parentWindow: BrowserWindow | null;
  defaultName: string;
}

export interface PickPathResult {
  canceled: boolean;
  filePath: string | undefined;
}

interface FilterSpec {
  name: string;
  extensions: string[];
}

async function showSave(
  parentWindow: BrowserWindow | null,
  title: string,
  defaultName: string,
  filters: FilterSpec[],
): Promise<PickPathResult> {
  const opts = { title, defaultPath: defaultName, filters };
  const r =
    parentWindow !== null
      ? await dialog.showSaveDialog(parentWindow, opts)
      : await dialog.showSaveDialog(opts);
  return { canceled: r.canceled, filePath: r.filePath };
}

const FILE_KINDS: Record<ExportFormat, { title: string; name: string }> = {
  png: { title: "PNG", name: "PNG image" },
  jpeg: { title: "JPEG", name: "JPEG image" },
  tiff: { title: "TIFF", name: "TIFF image" },
  pdf: { title: "PDF", name: "PDF document" },
};

export async function pickExportPath(
  format: ExportFormat,
  { parentWindow, defaultName }: PickPathInput,
): Promise<PickPathResult> {
  const { title, name } = FILE_KINDS[format];
  return showSave(parentWindow, `Export figure as ${title}`, defaultName, [
    { name, extensions: [...EXPORT_EXTENSIONS[format]] },
  ]);
}

export async function pickMosaicSavePath(
  input: PickPathInput,
): Promise<PickPathResult> {
  return showSave(
    input.parentWindow,
    "Save mosaic project",
    input.defaultName,
    [{ name: "Mosaic project", extensions: ["mosaic"] }],
  );
}

/** The first path that was chosen, or null when it was canceled. */
async function showOpen(
  parentWindow: BrowserWindow | null,
  opts: Electron.OpenDialogOptions,
): Promise<string | null> {
  const r =
    parentWindow !== null
      ? await dialog.showOpenDialog(parentWindow, opts)
      : await dialog.showOpenDialog(opts);
  return r.canceled ? null : (r.filePaths[0] ?? null);
}

export interface PickOpenInput {
  parentWindow: BrowserWindow | null;
}

export async function pickMosaicOpenPath(
  input: PickOpenInput,
): Promise<PickPathResult> {
  const filePath = await showOpen(input.parentWindow, {
    title: "Open mosaic project",
    filters: [{ name: "Mosaic project", extensions: ["mosaic"] }],
    properties: ["openFile"],
  });
  return { canceled: filePath === null, filePath: filePath ?? undefined };
}

export async function pickFolder(input: PickOpenInput): Promise<string | null> {
  return showOpen(input.parentWindow, {
    title: "Open folder",
    properties: ["openDirectory"],
  });
}
