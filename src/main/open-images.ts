import { stat } from "node:fs/promises";
import path from "node:path";
import type {
  BrowserWindow,
  OpenDialogOptions,
  OpenDialogReturnValue,
} from "electron";
import type {
  ImageHeader,
  OpenedImageDto,
  OpenImagesResult,
} from "../preload/api";
import { mimeFromExt, type ImageMime } from "./mime";

/**
 * Decoupled from `electron.dialog` so tests can stub it. Production wires
 * this to `dialog.showOpenDialog` in `src/main/index.ts`.
 */
export type ShowOpenDialog = (
  parent: BrowserWindow | null,
  options: OpenDialogOptions,
) => Promise<OpenDialogReturnValue>;

export interface PickAndProbeInput {
  parentWindow: BrowserWindow | null;
  showOpenDialog: ShowOpenDialog;
  /** Rejects with the reason, as `ImageHelper.probe` does. */
  probe: (filePath: string, mime: ImageMime) => Promise<ImageHeader>;
}

/** "4 GB" as Finder counts it, not 4 GiB (large images design D3). */
export const MAX_IMAGE_BYTES = 4_000_000_000;

const FILTERS = [
  { name: "Images", extensions: ["png", "jpg", "jpeg", "tif", "tiff"] },
];

export async function pickAndProbeImages(
  input: PickAndProbeInput,
): Promise<OpenImagesResult> {
  const r = await input.showOpenDialog(input.parentWindow, {
    title: "Add images to figure",
    filters: FILTERS,
    properties: ["openFile", "multiSelections"],
  });
  if (r.canceled || r.filePaths.length === 0) return { canceled: true };

  // All at once, so that the headers wait together in the helper's queue. One
  // by one, a working copy of an earlier import could get in before each.
  const outcomes = await Promise.all(
    r.filePaths.map((filePath) => openOrRefuse(filePath, input.probe)),
  );
  const files: OpenedImageDto[] = [];
  const refused: string[] = [];
  for (const outcome of outcomes) {
    if (typeof outcome === "string") refused.push(outcome);
    else if (outcome !== null) files.push(outcome);
  }
  return { canceled: false, files, refused };
}

/**
 * The image, or the sentence that says why it can't be used, or null for a
 * file of another kind. Never rejects: one bad file must not cost the batch.
 */
async function openOrRefuse(
  filePath: string,
  probe: PickAndProbeInput["probe"],
): Promise<OpenedImageDto | string | null> {
  const mime = mimeFromExt(filePath);
  if (mime === null) return null;
  const name = path.basename(filePath);
  const bytes = await fileSize(filePath);
  if (bytes > MAX_IMAGE_BYTES) {
    return `${name} is ${gigabytes(bytes)} GB. Mosaic Builder can open files up to 4 GB.`;
  }
  try {
    const header = await probe(filePath, mime);
    return { ...header, filePath: path.resolve(filePath), mime };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return `${name} could not be opened: ${reason}.`;
  }
}

/** 0 when the disk won't say: the probe then fails too, and has the reason. */
async function fileSize(filePath: string): Promise<number> {
  try {
    return (await stat(filePath)).size;
  } catch {
    return 0;
  }
}

/** Rounded up, so that a file just over the limit doesn't read "4.0 GB". */
function gigabytes(bytes: number): string {
  return (Math.ceil(bytes / 100_000_000) / 10).toFixed(1);
}
