import { writeFile, readFile, stat, rename, rm } from "node:fs/promises";
import path from "node:path";
import { validateMosaicFile, type MosaicFile } from "../renderer/model/schema";
import { withRelPathsFor } from "../renderer/model/serialize";
import type {
  ImageHeader,
  MissingImageDto,
  ResolvedImageDto,
  SaveProjectInput,
  SaveProjectResult,
} from "../preload/api";
import { mimeFromExt, type ImageMime } from "./mime";

export type LoadProjectResult =
  | { ok: false; error: string }
  | {
      ok: true;
      file: MosaicFile;
      images: ResolvedImageDto[];
      missing: MissingImageDto[];
    };

/** Rejects with the reason, as `ImageHelper.probe` does. */
type ProbeImage = (filePath: string, mime: ImageMime) => Promise<ImageHeader>;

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
      message: e instanceof Error ? e.message : String(e),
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
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return {
      ok: false,
      error: `JSON parse: ${e instanceof Error ? e.message : String(e)}`,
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
  return { ok: true, file, images, missing };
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
