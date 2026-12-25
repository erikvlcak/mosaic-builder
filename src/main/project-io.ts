import { writeFile, readFile, stat, rename, rm } from "node:fs/promises";
import path from "node:path";
import {
  validateMosaicFile,
  type MosaicFile,
  type MosaicFolder,
} from "../renderer/model/schema";
import { isInside, pathKey } from "../renderer/model/paths";
import { withRelPathsFor } from "../renderer/model/serialize";
import type {
  MissingImageDto,
  ResolvedImageDto,
  SaveProjectInput,
  SaveProjectResult,
} from "../preload/api";
import type { ProbeImage } from "./images/helper-host";
import { messageOf } from "./message-of";
import { mimeFromExt } from "./mime";

export type LoadProjectResult =
  | { ok: false; error: string }
  | {
      ok: true;
      file: MosaicFile;
      images: ResolvedImageDto[];
      missing: MissingImageDto[];
      folders: MosaicFolder[];
    };

const ALLOWED_EXT = [".mosaic"];

export async function saveProjectToPath(
  target: string,
  file: MosaicFile,
): Promise<void> {
  const ext = path.extname(target).toLowerCase();
  if (!ALLOWED_EXT.includes(ext)) {
    throw new Error(
      `saveProjectToPath: extension must be .mosaic (got "${ext}")`,
    );
  }
  const json = JSON.stringify(file, null, 2);
  // Atomic replace: write to a sibling temp file, then rename over the target.
  // rename is atomic on the same filesystem (POSIX and NTFS), so a crash or
  // power loss mid-write can never truncate the user's existing good file —
  // the worst case is a leftover .tmp, which we clean up on failure.
  const tmp = `${target}.tmp`;
  try {
    await writeFile(tmp, json, "utf8");
    await rename(tmp, target);
  } catch (e) {
    await rm(tmp, { force: true }).catch(() => undefined);
    throw e;
  }
}

/**
 * Save writes straight to a known `filePath`; only an untitled tab or a
 * Save As (no `filePath`) asks `pick` for one (design D14).
 */
export async function saveProject(
  input: SaveProjectInput,
  pick: (
    defaultName: string,
  ) => Promise<{ canceled: boolean; filePath?: string | undefined }>,
): Promise<SaveProjectResult> {
  let target = input.filePath;
  if (target === undefined) {
    const picked = await pick(input.defaultName);
    if (picked.canceled || picked.filePath === undefined) {
      return { ok: false, reason: "canceled" };
    }
    target = picked.filePath;
  }
  try {
    await saveProjectToPath(target, withRelPathsFor(input.file, target));
    return { ok: true, filePath: target };
  } catch (e) {
    return {
      ok: false,
      reason: "write-failed",
      message: messageOf(e),
    };
  }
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
  return { ok: true, file, images, missing, folders };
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
  const hasItsName =
    pathKey(path.basename(place)) === pathKey(path.basename(saved));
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

async function isFolder(folder: string): Promise<boolean> {
  try {
    return (await stat(folder)).isDirectory();
  } catch {
    return false;
  }
}
