import path from "node:path";
import type {
  BrowserWindow,
  OpenDialogOptions,
  OpenDialogReturnValue,
} from "electron";
import type {
  OpenedImageDto,
  OpenImagesResult,
  ReadPathsResult,
} from "../preload/api";
import {
  gigabytesRoundedUp,
  MAX_FILE_BYTES,
} from "../renderer/model/file-size";
import { onDisk, type Disk } from "./disk/disk";
import { isSilent } from "./disk/silent";
import { isFolder } from "./folders/list-folder";
import type { ProbeImage } from "./images/helper-host";
import { messageOf } from "../renderer/model/message-of";
import { mimeFromExt } from "./mime";
import type { RefusedServer } from "./servers";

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
  probe: ProbeImage;
  /** The file name of the one image to look for. */
  locate?: string | undefined;
  disk?: Disk;
}

const FILTERS = [
  { name: "Images", extensions: ["png", "jpg", "jpeg", "tif", "tiff"] },
];

export async function pickAndProbeImages(
  input: PickAndProbeInput,
): Promise<OpenImagesResult> {
  const { locate, disk = onDisk } = input;
  const title =
    locate === undefined ? "Add images to figure" : `Locate ${locate}`;
  const r = await input.showOpenDialog(input.parentWindow, {
    title,
    // A Mac shows only this one.
    message: title,
    filters: FILTERS,
    properties:
      locate === undefined ? ["openFile", "multiSelections"] : ["openFile"],
  });
  if (r.canceled || r.filePaths.length === 0) return { canceled: true };

  // The dialog can offer files of other types as well.
  const images = r.filePaths.filter((p) => mimeFromExt(p) !== null);
  return {
    canceled: false,
    ...(await openAll(images, input.probe, () => null, disk)),
  };
}

/** For what is dropped from the system (file tree, design D17). */
export async function readPaths(
  paths: readonly string[],
  probe: ProbeImage,
  refusedServer: RefusedServer = () => null,
  disk: Disk = onDisk,
): Promise<ReadPathsResult> {
  const areFolders = await Promise.all(
    paths.map((p) => refusedServer(p) === null && isFolder(p, disk)),
  );
  const folders = paths.filter((_, i) => areFolders[i]);
  const others = paths.filter((_, i) => !areFolders[i]);
  return { folders, ...(await openAll(others, probe, refusedServer, disk)) };
}

async function openAll(
  filePaths: readonly string[],
  probe: ProbeImage,
  refusedServer: RefusedServer,
  disk: Disk,
): Promise<Omit<ReadPathsResult, "folders">> {
  // All at once, so that the headers wait together in the helper's queue. One
  // by one, a working copy of an earlier import could get in before each.
  const outcomes = await Promise.all(
    filePaths.map((filePath) =>
      openOrRefuse(filePath, probe, refusedServer, disk),
    ),
  );
  const files: OpenedImageDto[] = [];
  const refused: string[] = [];
  for (const outcome of outcomes) {
    if (typeof outcome === "string") refused.push(outcome);
    else files.push(outcome);
  }
  return { files, refused };
}

/**
 * The image, or the sentence that says why it can't be used. Never rejects:
 * one bad file must not cost the batch.
 */
async function openOrRefuse(
  filePath: string,
  probe: ProbeImage,
  refusedServer: RefusedServer,
  disk: Disk,
): Promise<OpenedImageDto | string> {
  const mime = mimeFromExt(filePath);
  const name = path.basename(filePath);
  if (mime === null) return `${name} is not a PNG, JPEG or TIFF image.`;
  const server = refusedServer(filePath);
  if (server !== null) {
    return `${name} is on the server ${server}, which you haven't opened anything from. Open its folder first.`;
  }
  try {
    const bytes = await fileSize(filePath, disk);
    if (bytes > MAX_FILE_BYTES) {
      return `${name} is ${gigabytesRoundedUp(bytes)} GB. Mosaic Builder can open files up to 4 GB.`;
    }
    const header = await probe(filePath, mime);
    return { ...header, filePath: path.resolve(filePath), mime };
  } catch (err) {
    return `${name} could not be opened: ${messageOf(err)}.`;
  }
}

/** 0 when the disk won't say: the probe then fails too, and has the reason. */
async function fileSize(filePath: string, disk: Disk): Promise<number> {
  try {
    return (await disk.stat(filePath)).bytes;
  } catch (err) {
    if (isSilent(err)) throw err;
    return 0;
  }
}
