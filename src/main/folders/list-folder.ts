import type { Dirent } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import type { FolderEntry, FolderListing } from "../../preload/api";
import { mimeFromExt } from "../mime";

/** Windows keeps these in every drive, and Explorer hides them. */
const SYSTEM_FOLDERS = new Set(["$recycle.bin", "system volume information"]);

const byName = new Intl.Collator(undefined, { numeric: true });

/** Only what lies directly in the folder (file tree, design D2). Never rejects. */
export async function listFolder(folder: string): Promise<FolderListing> {
  let items: Dirent[];
  try {
    items = await readdir(folder, { withFileTypes: true });
  } catch (err) {
    return { ok: false, reason: isGone(err) ? "missing" : "unreadable" };
  }
  const found = await Promise.all(items.map((item) => entryOf(folder, item)));
  const entries = found
    .filter((entry) => entry !== null)
    .sort(
      (a, b) =>
        Number(a.kind === "image") - Number(b.kind === "image") ||
        byName.compare(a.name, b.name),
    );
  return { ok: true, entries };
}

/** Whether a failed read means that there is no such folder. */
export function isGone(err: unknown): boolean {
  const { code } = err as NodeJS.ErrnoException;
  return code === "ENOENT" || code === "ENOTDIR";
}

/** Null for what the tree doesn't show. */
async function entryOf(
  folder: string,
  item: Dirent,
): Promise<FolderEntry | null> {
  const { name } = item;
  if (name.startsWith(".") || SYSTEM_FOLDERS.has(name.toLowerCase())) {
    return null;
  }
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
    return { kind: "image", name, path: entryPath, mime, stamp };
  } catch {
    // Deleted since the folder was read, or a link to nothing.
    return null;
  }
}
