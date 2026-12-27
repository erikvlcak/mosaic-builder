import type { Dirent } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import type { FolderEntry, FolderListing } from "../../preload/api";
import { isHiddenName } from "../../renderer/model/paths";
import { onDisk, type Disk } from "../disk/disk";
import { mimeFromExt } from "../mime";
import { realPathOf } from "../real-path";

const byName = new Intl.Collator(undefined, { numeric: true });

/** Only what lies directly in the folder (file tree, design D2). Never rejects. */
export async function listFolder(folder: string): Promise<FolderListing> {
  let items: Dirent[];
  try {
    items = await readdir(folder, { withFileTypes: true });
  } catch (err) {
    return { ok: false, reason: isGone(err) ? "missing" : "unreadable" };
  }
  // Once for all its files, because a folder can hold thousands.
  const realFolder = await realPathOf(folder);
  const found = await Promise.all(
    items.map((item) => entryOf(folder, item, realFolder)),
  );
  const entries = found
    .filter((entry) => entry !== null)
    .sort(
      (a, b) =>
        Number(a.kind === "image") - Number(b.kind === "image") ||
        byName.compare(a.name, b.name),
    );
  return { ok: true, entries };
}

/** Those that aren't there any more. It reads none of them. Never rejects. */
export async function missingFolders(
  folders: readonly string[],
  disk: Disk = onDisk,
): Promise<string[]> {
  const missing = await Promise.all(folders.map((f) => isMissing(f, disk)));
  return folders.filter((_, i) => missing[i]);
}

/** One that can't be read isn't missing: opening it tells the user so. */
async function isMissing(folder: string, disk: Disk): Promise<boolean> {
  try {
    return (await disk.stat(folder)).kind !== "folder";
  } catch (err) {
    return isGone(err);
  }
}

/** Whether the disk says that a folder is there. False for one it can't tell. */
export async function isFolder(
  folder: string,
  disk: Disk = onDisk,
): Promise<boolean> {
  try {
    return (await disk.stat(folder)).kind === "folder";
  } catch {
    return false;
  }
}

/** Whether a failed read means that there is no such folder. */
function isGone(err: unknown): boolean {
  const { code } = err as NodeJS.ErrnoException;
  return code === "ENOENT" || code === "ENOTDIR";
}

/** Null for what the tree doesn't show. */
async function entryOf(
  folder: string,
  item: Dirent,
  realFolder: string | undefined,
): Promise<FolderEntry | null> {
  const { name } = item;
  if (isHiddenName(name)) return null;
  const entryPath = path.join(folder, name);
  const mime = mimeFromExt(name);
  if (item.isDirectory()) return { kind: "folder", name, path: entryPath };
  if (mime === null && !item.isSymbolicLink()) return null;
  try {
    // Follows a link, which `item` doesn't.
    const target = await stat(entryPath);
    if (target.isDirectory()) return { kind: "folder", name, path: entryPath };
    if (mime === null || !target.isFile()) return null;
    const stamp = { bytes: target.size, mtimeMs: target.mtimeMs };
    const realPath = item.isSymbolicLink()
      ? await realPathOf(entryPath)
      : realFolder && path.join(realFolder, name);
    return {
      kind: "image",
      name,
      path: entryPath,
      mime,
      stamp,
      ...(realPath !== undefined ? { realPath } : {}),
    };
  } catch {
    // Deleted since the folder was read, or a link to nothing.
    return null;
  }
}
