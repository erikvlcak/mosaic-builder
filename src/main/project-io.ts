import { createHash, randomBytes } from "node:crypto";
import { writeFile, readFile, realpath, stat, rm } from "node:fs/promises";
import path from "node:path";
import {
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
import { isFolder } from "./folders/list-folder";
import type { ProbeImage } from "./images/helper-host";
import { messageOf } from "../renderer/model/message-of";
import { codeOf, findDestination, replaceFile } from "./replace-file";
import { mimeFromExt } from "./mime";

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
): Promise<string> {
  const ext = path.extname(target).toLowerCase();
  if (!ALLOWED_EXT.includes(ext)) {
    throw new Error(
      `saveProjectToPath: extension must be .mosaic (got "${ext}")`,
    );
  }
  const json = JSON.stringify(file, null, 2);
  const destination = await findDestination(target).catch((e: unknown) => {
    throw new Error(`${messageOf(e)}. ${SAVE_ELSEWHERE}`);
  });
  // Atomic replace: write to a sibling temp file, then rename over the target.
  // rename is atomic on the same filesystem (POSIX and NTFS), so a crash or
  // power loss mid-write can never truncate the user's existing good file —
  // the worst case is a leftover .tmp, which we clean up on failure. Its name
  // is its own, because two saves can run at the same time.
  const tmp = `${destination.path}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    const { mode } = destination;
    await writeFile(tmp, json, mode === undefined ? {} : { mode }).catch(
      (e: unknown) => {
        throw new Error(writeProblem(e));
      },
    );
    await replaceFile(tmp, destination).catch(() => {
      throw new Error(
        `another program is using ${path.basename(target)}. Try again in a moment.`,
      );
    });
  } catch (e) {
    await rm(tmp, { force: true }).catch(() => undefined);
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
}

/**
 * Save writes straight to a known `filePath`; only an untitled tab or a
 * Save As (no `filePath`) asks `pick` for one (design D14).
 */
export async function saveProject(
  input: SaveProjectInput,
  { pick, askChanged }: SaveProjectDeps,
): Promise<SaveProjectResult> {
  let target = input.filePath;
  if (target !== undefined && (await hasChanged(target, input.version))) {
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
  if (await isOneOf(input.openElsewhere ?? [], target)) {
    return {
      ok: false,
      reason: "write-failed",
      message: `${path.basename(target)} is open in another tab. Close that tab first, or choose another name.`,
    };
  }
  try {
    const version = await saveProjectToPath(
      target,
      withRelPathsFor(input.file, target),
    );
    return { ok: true, filePath: target, version };
  } catch (e) {
    return {
      ok: false,
      reason: "write-failed",
      message: messageOf(e),
    };
  }
}

/** False for a file that is gone or can't be read: nothing to lose is known. */
async function hasChanged(
  filePath: string,
  version: string | undefined,
): Promise<boolean> {
  if (version === undefined) return false;
  try {
    return versionOf(await readFile(filePath, "utf8")) !== version;
  } catch {
    return false;
  }
}

/** Links and other spellings included. */
async function isOneOf(
  files: readonly string[],
  target: string,
): Promise<boolean> {
  const real = (file: string) => realpath(file).catch(() => file);
  const wanted = await real(target);
  const others = await Promise.all(files.map(real));
  return others.some((other) => samePath(other, wanted));
}

export async function loadProjectFromPath(
  target: string,
  probe: ProbeImage,
): Promise<LoadProjectResult> {
  let raw: string;
  try {
    raw = await readFile(target, "utf8");
  } catch (e) {
    return { ok: false, error: messageOf(e) };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return {
      ok: false,
      error: `JSON parse: ${messageOf(e)}`,
    };
  }
  const v = validateMosaicFile(parsed);
  if (!v.ok) return { ok: false, error: v.error };
  const file = v.value;

  const baseDir = path.dirname(target);
  // All at once, as for an import: one by one, a working copy of another tab
  // could get into the helper's queue before each header.
  const found = await Promise.all(
    file.state.pool.map((item) => findImage(item, baseDir, probe)),
  );
  const images: ResolvedImageDto[] = [];
  const missing: MissingImageDto[] = [];
  for (const image of found) {
    if ("filePath" in image) images.push(image);
    else missing.push(image);
  }
  const saved = file.schemaVersion === 5 ? (file.folders ?? []) : [];
  const folders = await Promise.all(
    saved.map((f) => findFolder(f, baseDir, file.state.pool, images)),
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
): Promise<MosaicFolder> {
  const asSaved = { path: saved, expanded };
  if (relPath === undefined) return asSaved;
  const place = path.resolve(baseDir, relPath);
  if (!(await isFolder(place))) return asSaved;
  // "." and ".." always lead to some folder. For a project that was moved out
  // of its image folder it is a strange one, and the right one is still there.
  // A duplicate of the folder has another name too, but brought its images.
  const hasItsName = samePath(path.basename(place), path.basename(saved));
  if (
    !hasItsName &&
    !movedAlong(saved, place, pool, images) &&
    (await isFolder(saved))
  ) {
    return asSaved;
  }
  return { path: place, expanded };
}

/** Whether an image of the folder `saved` was found at the same spot in `place`. */
function movedAlong(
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
): Promise<ResolvedImageDto | MissingImageDto> {
  const tries: string[] = [];
  // Before the absolute path, which may still hold another file: after a move
  // the image that counts is the one that moved along.
  if (typeof item.relPath === "string") {
    tries.push(path.resolve(baseDir, item.relPath));
  }
  if (typeof item.filePath === "string" && path.isAbsolute(item.filePath)) {
    // Avoid duplicate try if relPath already resolved to the same absolute path.
    const abs = path.resolve(item.filePath);
    if (!tries.includes(abs)) tries.push(abs);
  }
  for (const filePath of tries) {
    if (!(await isFile(filePath))) continue;
    const mime = mimeFromExt(filePath) ?? item.mime;
    const image: ResolvedImageDto = { imageId: item.id, filePath, mime };
    try {
      return { ...image, header: await probe(filePath, mime) };
    } catch {
      return image;
    }
  }
  return { imageId: item.id, filename: item.filename, attemptedPaths: tries };
}

async function isFile(filePath: string): Promise<boolean> {
  try {
    return (await stat(filePath)).isFile();
  } catch {
    return false;
  }
}
