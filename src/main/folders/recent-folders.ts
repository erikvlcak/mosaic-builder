import { stat } from "node:fs/promises";
import path from "node:path";
import type { RecentFolder } from "../../preload/api";
import { pathKey } from "../../renderer/model/paths";
import { isGone } from "./list-folder";

/** Those that still exist, in the same order (file tree, design D10). */
export async function recentFolders(
  folders: readonly string[],
): Promise<RecentFolder[]> {
  const exist = await Promise.all(folders.map(isFolder));
  return labelFolders(folders.filter((_, i) => exist[i]));
}

/** One that can't be read stays: opening it tells the user so. */
async function isFolder(folder: string): Promise<boolean> {
  try {
    return (await stat(folder)).isDirectory();
  } catch (err) {
    return !isGone(err);
  }
}

/** The shortest labels that tell the folders apart. */
export function labelFolders(folders: readonly string[]): RecentFolder[] {
  return folders.map((folder) => {
    const key = pathKey(folder);
    const others = folders.filter((other) => pathKey(other) !== key);
    const depth = path.dirname(folder).split(path.sep).length;
    let parents = 0;
    while (
      parents < depth &&
      others.some((other) => label(other, parents) === label(folder, parents))
    ) {
      parents++;
    }
    return { path: folder, label: label(folder, parents) };
  });
}

/** The folder's name, followed by where it is: `images — 2025/figure 1`. */
function label(folder: string, parents: number): string {
  // The disk can spell one name in two ways that look the same.
  const { dir, base } = path.parse(folder.normalize("NFC"));
  // A drive has no name.
  if (base === "") return dir;
  if (parents === 0) return base;
  const above = dir.split(path.sep).filter((part) => part !== "");
  const where =
    parents > above.length ? dir : above.slice(-parents).join(path.sep);
  return `${base} — ${where}`;
}
