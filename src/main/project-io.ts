import { createHash, randomBytes } from "node:crypto";
import path from "node:path";
import {
  savedByAnother,
  validateMosaicFile,
  type MosaicFile,
  type MosaicFolder,
} from "../renderer/model/schema";
import { isInside, pathKey, samePath } from "../renderer/model/paths";
import { withRelPathsFor } from "../renderer/model/serialize";
import type {
  MissingImageDto,
  ResolvedImageDto,
  SaveProjectInput,
  SaveProjectResult,
} from "../preload/api";
import { onDisk, type Disk } from "./disk/disk";
import { atMost, isSilent } from "./disk/silent";
import { isFolder } from "./folders/list-folder";
import type { ProbeImage } from "./images/helper-host";
import { messageOf } from "../renderer/model/message-of";
import { codeOf } from "./replace-file";
import { mimeFromExt } from "./mime";
import type { RefusedServer } from "./servers";

export type LoadProjectResult =
  | { ok: false; error: string }
  | {
      ok: true;
      version: string;
      file: MosaicFile;
      images: ResolvedImageDto[];
      missing: MissingImageDto[];
      folders: MosaicFolder[];
    };

const ALLOWED_EXT = [".mosaic"];

/** Gives the version of what it wrote. */
export async function saveProjectToPath(
  target: string,
  file: MosaicFile,
  disk: Disk = onDisk,
): Promise<string> {
  const ext = path.extname(target).toLowerCase();
  if (!ALLOWED_EXT.includes(ext)) {
    throw new Error(
      `saveProjectToPath: extension must be .mosaic (got "${ext}")`,
    );
  }
  const json = JSON.stringify(file, null, 2);
  const destination = await disk.findDestination(target).catch((e: unknown) => {
    throw new Error(`${messageOf(e)}. ${SAVE_ELSEWHERE}`);
  });
  // Atomic replace: write to a sibling temp file, then rename over the target.
  // rename is atomic on the same filesystem (POSIX and NTFS), so a crash or
  // power loss mid-write can never truncate the user's existing good file —
  // the worst case is a leftover .tmp, which we clean up on failure. Its name
  // is its own, because two saves can run at the same time.
  const tmp = `${destination.path}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    await disk.writeNew(tmp, json, destination.mode).catch((e: unknown) => {
      throw new Error(writeProblem(e));
    });
    await disk.replaceFile(tmp, destination).catch((e: unknown) => {
      throw new Error(
        isSilent(e)
          ? writeProblem(e)
          : `another program is using ${path.basename(target)}. Try again in a moment.`,
      );
    });
  } catch (e) {
    await atMost(1_000, disk.remove(tmp)).catch(() => undefined);
    throw e;
  }
  return versionOf(json);
}

const SAVE_ELSEWHERE = "Save As… can write the project elsewhere.";

/** In the user's words: the system's name a file that the user never made. */
function writeProblem(err: unknown): string {
  switch (codeOf(err)) {
    case "ENOENT":
    case "ENOTDIR":
      return `its folder is gone. ${SAVE_ELSEWHERE}`;
    case "EACCES":
    case "EPERM":
    case "EROFS":
      return `its folder can't be written to. ${SAVE_ELSEWHERE}`;
    case "ETIMEDOUT":
      return `${messageOf(err)}. ${SAVE_ELSEWHERE}`;
    case "ENOSPC":
      return `the disk is full. ${SAVE_ELSEWHERE}`;
    default:
      return `the system reports ${codeOf(err) ?? messageOf(err)}.`;
  }
}

/**
 * By content: a sync folder or a network drive can give a file another time
 * without another program having changed it.
 */
function versionOf(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

export interface SaveProjectDeps {
  pick: (
    defaultName: string,
  ) => Promise<{ canceled: boolean; filePath?: string | undefined }>;
  /** The tab's file holds something that the tab has never seen. */
  askChanged: (name: string) => Promise<"overwrite" | "save-as" | "cancel">;
  disk?: Disk;
}

/**
 * Save writes straight to a known `filePath`; only an untitled tab or a
 * Save As (no `filePath`) asks `pick` for one (design D14).
 */
export async function saveProject(
  input: SaveProjectInput,
  { pick, askChanged, disk = onDisk }: SaveProjectDeps,
): Promise<SaveProjectResult> {
  const failed = (message: string): SaveProjectResult => ({
    ok: false,
    reason: "write-failed",
    message,
  });
  let target = input.filePath;
  let changed: boolean;
  try {
    changed =
      target !== undefined && (await hasChanged(target, input.version, disk));
  } catch (e) {
    return failed(writeProblem(e));
  }
  if (target !== undefined && changed) {
    const choice = await askChanged(path.basename(target));
    if (choice === "cancel") return { ok: false, reason: "canceled" };
    if (choice === "save-as") target = undefined;
  }
  if (target === undefined) {
    const picked = await pick(input.defaultName);
    if (picked.canceled || picked.filePath === undefined) {
      return { ok: false, reason: "canceled" };
    }
    target = picked.filePath;
  }
  if (await isOneOf(input.openElsewhere ?? [], target, disk)) {
    return failed(
      `${path.basename(target)} is open in another tab. Close that tab first, or choose another name.`,
    );
  }
  try {
    const version = await saveProjectToPath(
      target,
      withRelPathsFor(input.file, target),
      disk,
    );
    return { ok: true, filePath: target, version };
  } catch (e) {
    return failed(messageOf(e));
  }
}

/**
 * False for a file that is gone or can't be read: nothing to lose is known.
 * Rejects when its drive doesn't answer.
 */
async function hasChanged(
  filePath: string,
  version: string | undefined,
  disk: Disk,
): Promise<boolean> {
  if (version === undefined) return false;
  try {
    return versionOf(await disk.readText(filePath)) !== version;
  } catch (e) {
    if (isSilent(e)) throw e;
    return false;
  }
}

/** Links and other spellings included. */
async function isOneOf(
  files: readonly string[],
  target: string,
  disk: Disk,
): Promise<boolean> {
  const real = (file: string) => disk.realPath(file).catch(() => file);
  const wanted = await real(target);
  const others = await Promise.all(files.map(real));
  return others.some((other) => samePath(other, wanted));
}

/** `refused` stands before everything that the project file names. */
export async function loadProjectFromPath(
  target: string,
  probe: ProbeImage,
  refused: RefusedServer = () => null,
  disk: Disk = onDisk,
): Promise<LoadProjectResult> {
  const name = path.basename(target);
  const failed = (error: string): LoadProjectResult => ({ ok: false, error });
  let raw: string;
  try {
    raw = await disk.readText(target);
  } catch (e) {
    if (isGone(e)) return failed(`${name} isn't there any more.`);
    const why = isSilent(e) ? messageOf(e) : (codeOf(e) ?? messageOf(e));
    return failed(`${name} can't be read (${why}).`);
  }
  const damaged = (why: string): LoadProjectResult => {
    console.warn(`${name} was refused: ${why}`);
    return failed(`${name} is damaged or is not a Mosaic Builder project.`);
  };
  let parsed: unknown;
  try {
    // Some editors put a byte order mark before the text.
    parsed = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch (e) {
    return damaged(messageOf(e));
  }
  switch (savedByAnother(parsed)) {
    case "older":
      return failed(
        `${name} was saved by an older version of Mosaic Builder, and this version can't open it.`,
      );
    case "newer":
      return failed(
        `${name} was saved by a newer version of Mosaic Builder. Update the app to open it.`,
      );
    case null:
  }
  const v = validateMosaicFile(parsed);
  if (!v.ok) return damaged(v.error);
  const file = v.value;

  const baseDir = path.dirname(target);
  // All at once, as for an import: one by one, a working copy of another tab
  // could get into the helper's queue before each header.
  const found = await Promise.all(
    file.state.pool.map((item) =>
      findImage(item, baseDir, probe, refused, disk),
    ),
  );
  const images: ResolvedImageDto[] = [];
  const missing: MissingImageDto[] = [];
  for (const image of found) {
    if ("filePath" in image) images.push(image);
    else missing.push(image);
  }
  const canOpen = (folder: string): Promise<boolean> =>
    refused(folder) === null ? isFolder(folder, disk) : Promise.resolve(false);
  const folders = await Promise.all(
    (file.folders ?? []).map((f) =>
      findFolder(f, baseDir, file.state.pool, images, canOpen),
    ),
  );
  return {
    ok: true,
    version: versionOf(raw),
    file,
    images,
    missing,
    folders,
  };
}

/**
 * With `path` where the folder is now. As for an image, the one that moved
 * along with the project counts; without one, `path` stays as saved, whether
 * or not something is there.
 */
async function findFolder(
  { path: saved, relPath, expanded }: MosaicFolder,
  baseDir: string,
  pool: MosaicFile["state"]["pool"],
  images: readonly ResolvedImageDto[],
  canOpen: (folder: string) => Promise<boolean>,
): Promise<MosaicFolder> {
  const asSaved = { path: saved, expanded };
  if (relPath === undefined) return asSaved;
  const place = path.resolve(baseDir, relPath);
  if (!(await canOpen(place))) return asSaved;
  // Every experiment can have a folder "images", so its name says little when
  // the project's images are still at the saved place. "." and ".." always lead
  // to some folder. For a project that was moved out of its image folder it is
  // a strange one, and the right one is still there. A duplicate of the folder
  // has another name too, but brought its images.
  const hasItsName = samePath(path.basename(place), path.basename(saved));
  const isElsewhere = !hasItsName || hasImages(saved, saved, pool, images);
  if (
    isElsewhere &&
    !hasImages(saved, place, pool, images) &&
    (await canOpen(saved))
  ) {
    return asSaved;
  }
  return { path: place, expanded };
}

/** Whether an image of the folder `saved` was found at the same spot in `place`. */
function hasImages(
  saved: string,
  place: string,
  pool: MosaicFile["state"]["pool"],
  images: readonly ResolvedImageDto[],
): boolean {
  return pool.some(({ id, filePath }) => {
    if (typeof filePath !== "string" || !isInside(saved, filePath)) {
      return false;
    }
    const found = images.find((image) => image.imageId === id);
    // Cut from the keys: `path.relative` takes two spellings of one folder for
    // two folders.
    const below = pathKey(filePath).slice(pathKey(saved).length);
    return (
      found !== undefined && pathKey(found.filePath) === pathKey(place) + below
    );
  });
}

/** Never rejects: one bad image must not cost the project. */
async function findImage(
  item: MosaicFile["state"]["pool"][number],
  baseDir: string,
  probe: ProbeImage,
  refused: RefusedServer,
  disk: Disk,
): Promise<ResolvedImageDto | MissingImageDto> {
  const { id: imageId, filename } = item;
  const places: string[] = [];
  // Before the absolute path, which may still hold another file: after a move
  // the image that counts is the one that moved along.
  if (item.relPath !== undefined) {
    places.push(path.resolve(baseDir, item.relPath));
  }
  if (path.isAbsolute(item.filePath)) {
    // Avoid duplicate try if relPath already resolved to the same absolute path.
    const abs = path.resolve(item.filePath);
    if (!places.includes(abs)) places.push(abs);
  }
  const asked = places.filter((place) => refused(place) === null);
  const files = await Promise.all(asked.map((p) => fileAt(p, disk)));
  const first = files.find((file) => typeof file === "object");
  if (first !== undefined) {
    const { filePath } = first;
    const mime = mimeFromExt(filePath) ?? item.mime;
    const other = files.find(
      (file) => typeof file === "object" && isAnother(first, file),
    );
    const image: ResolvedImageDto = {
      imageId,
      filePath,
      mime,
      ...(typeof other === "object" ? { insteadOf: other.filePath } : {}),
    };
    try {
      return { ...image, header: await probe(filePath, mime) };
    } catch {
      return image;
    }
  }
  // It may well be there, so locating it is not what the user has to do.
  const locked = asked[files.indexOf("locked")];
  if (locked !== undefined) {
    return { imageId, filePath: locked, mime: item.mime };
  }
  const server = places.map(refused).find((name) => name !== null);
  return {
    imageId,
    filename,
    attemptedPaths: places,
    ...(server !== undefined ? { server } : {}),
  };
}

interface FoundFile {
  filePath: string;
  bytes: number;
  mtimeMs: number;
}

async function fileAt(
  filePath: string,
  disk: Disk,
): Promise<FoundFile | "none" | "locked"> {
  try {
    const { kind, bytes, mtimeMs } = await disk.stat(filePath);
    return kind === "file" ? { filePath, bytes, mtimeMs } : "none";
  } catch (e) {
    // Anything else, such as a drive that isn't connected, is no different to
    // the user from a file that is gone.
    const isLocked = codeOf(e) === "EACCES" || codeOf(e) === "EPERM";
    return isLocked ? "locked" : "none";
  }
}

/** The coarsest time that a disk keeps, on a memory stick. */
const TIME_STEP_MS = 2000;

/** A copy keeps the size and the time. */
function isAnother(a: FoundFile, b: FoundFile): boolean {
  return a.bytes !== b.bytes || Math.abs(a.mtimeMs - b.mtimeMs) > TIME_STEP_MS;
}

function isGone(err: unknown): boolean {
  return codeOf(err) === "ENOENT" || codeOf(err) === "ENOTDIR";
}
