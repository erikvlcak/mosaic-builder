/**
 * How paths are compared. The system hands back one folder in several
 * spellings: macOS with an accent joined to its letter or on its own, Windows
 * in any case. The spelling that came stays what is shown, saved and sent to
 * main; only a comparison goes through here.
 */

/** With a drive letter, or on a share. */
function isWindowsPath(path: string): boolean {
  return /^([a-z]:([\\/]|$)|\\\\)/i.test(path);
}

/** The same for two spellings of one path. Only for comparing. */
export function pathKey(path: string): string {
  const joined = path.normalize("NFC");
  // Elsewhere a backslash is an ordinary character of a name.
  const key = isWindowsPath(joined)
    ? joined.replaceAll("\\", "/").toLowerCase()
    : joined;
  return key.replace(/\/+$/, "");
}

export function samePath(a: string, b: string): boolean {
  return pathKey(a) === pathKey(b);
}

/** Whether `path` lies in `folder`, however deep. A folder isn't in itself. */
export function isInside(folder: string, path: string): boolean {
  return pathKey(path).startsWith(`${pathKey(folder)}/`);
}

export function isSameOrInside(folder: string, path: string): boolean {
  return samePath(folder, path) || isInside(folder, path);
}

/** Windows keeps these in every drive, and Explorer hides them. */
const SYSTEM_FOLDERS = new Set(["$recycle.bin", "system volume information"]);

/** Whether the file tree leaves out a file or folder of this name. */
export function isHiddenName(name: string): boolean {
  return name.startsWith(".") || SYSTEM_FOLDERS.has(name.toLowerCase());
}

/**
 * Whether the tree of these open folders can have the file: it lies in one of
 * them, with no hidden folder or name on the way. The open folder itself, and
 * what it lies in, can be hidden: the user chose it.
 */
export function isTreeFile(folders: readonly string[], path: string): boolean {
  return folders.some(
    (folder) =>
      isInside(folder, path) &&
      !pathKey(path)
        .slice(pathKey(folder).length)
        .split("/")
        .some(isHiddenName),
  );
}

/** The folders between `folder` and `path`, spelled as in `path`, outer first. */
export function foldersBetween(folder: string, path: string): string[] {
  const out: string[] = [];
  let parent = parentOf(path);
  while (isInside(folder, parent)) {
    out.unshift(parent);
    parent = parentOf(parent);
  }
  return out;
}

/**
 * The way to `path` from the open folder that it lies in: that one, then those
 * between. Empty when it lies in none of them.
 */
export function foldersTo(open: readonly string[], path: string): string[] {
  const top = open.find((folder) => isInside(folder, path));
  return top === undefined ? [] : [top, ...foldersBetween(top, path)];
}

function parentOf(path: string): string {
  const name = isWindowsPath(path) ? /[\\/]+[^\\/]*[\\/]*$/ : /\/+[^/]*\/*$/;
  return path.replace(name, "");
}
