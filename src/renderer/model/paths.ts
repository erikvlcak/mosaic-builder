/**
 * How paths are compared. The system hands back one folder in several
 * spellings: macOS with an accent joined to its letter or on its own, macOS and
 * Windows in any case. The spelling that came stays what is shown, saved and
 * sent to main; only a comparison goes through here.
 */

/**
 * A Mac's disk can be set up to tell capitals apart, but hardly any is, and
 * nothing in a path says so. The main process has a `navigator` too, which its
 * types don't know.
 */
const { navigator } = globalThis as { navigator?: { platform: string } };
const ON_MAC = navigator?.platform.startsWith("Mac") === true;

/** With a drive letter, or on a share. */
function isWindowsPath(path: string): boolean {
  return /^([a-z]:([\\/]|$)|\\\\)/i.test(path);
}

/** The same for two spellings of one path. Only for comparing. */
export function pathKey(path: string): string {
  const joined = path.normalize("NFC");
  // Elsewhere a backslash is an ordinary character of a name.
  const onWindows = isWindowsPath(joined);
  const slashed = onWindows ? joined.replaceAll("\\", "/") : joined;
  const key = onWindows || ON_MAC ? slashed.toLowerCase() : slashed;
  return key.replace(/\/+$/, "");
}

/**
 * The same for every path that leads to one file, also through a link.
 * `realPath` is what main says of it (`ImageHeader`).
 */
export function fileKey(path: string, realPath?: string): string {
  return pathKey(realPath ?? path);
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

/** Whether `path` is the open folder, or its tree can have it. */
export function isSameOrInTree(folder: string, path: string): boolean {
  return samePath(folder, path) || isTreeFile([folder], path);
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
 * The way to `path` from the open folder whose tree has it: that one, then those
 * between. Empty when no tree can have it.
 */
export function foldersTo(open: readonly string[], path: string): string[] {
  const top = open.find((folder) => isTreeFile([folder], path));
  return top === undefined ? [] : [top, ...foldersBetween(top, path)];
}

/** The folder that a file or folder lies in, spelled as in `path`. */
export function parentOf(path: string): string {
  const name = isWindowsPath(path) ? /[\\/]+[^\\/]*[\\/]*$/ : /\/+[^/]*\/*$/;
  return path.replace(name, "");
}
