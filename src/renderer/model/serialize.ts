/**
 * Pure serializer/deserializer between runtime FigureState (+ canvas)
 * and the on-disk MosaicFileV1 shape. No fs, no IPC — those happen one
 * layer up in the main-process project-io.
 *
 * Path strategy:
 *   - On save: main adds `relPath` (`withRelPathsFor`) = posix-style path
 *     relative to the .mosaic file's containing directory, when both paths
 *     share a common root. If they don't (different windows volumes, etc.),
 *     it omits relPath and leaves `filePath` as the only hint. The open folders
 *     get theirs the same way, next to `path`.
 *   - On load: the runtime `pool[]` strips relPath/sha256 — they're not
 *     part of FigureState. Main has resolved the files by then.
 */

import type { FigureState, LetterOverride } from "./figure-state";
import type { ImagePoolItem } from "./pool";
import type { Annotation } from "./annotations";
import type { MosaicFile, MosaicFileV5, MosaicFolder } from "./schema";
import { NO_FOLDERS, openFolder, type FolderSet } from "./folders";
import { migrateAnnotationsV1ToV2 } from "./migrate-v1-to-v2";
import { uniformLayoutFor } from "./grid-layout";
import { isSameOrInside, pathKey } from "./paths";

export interface ToMosaicInput {
  state: FigureState;
  canvas: { widthPx: number; heightPx: number; background: string };
  appVersion: string;
  folders?: FolderSet;
  /** When the figure was first saved. Omitted for the first save. */
  createdAt?: string | undefined;
  /** Defaults to `() => new Date().toISOString()`. Test seam. */
  now?: () => string;
}

export function toMosaicFile(inp: ToMosaicInput): MosaicFileV5 {
  const now = inp.now ?? (() => new Date().toISOString());
  const stamp = now();
  const folders = savedFolders(inp.folders ?? NO_FOLDERS);

  return {
    schemaVersion: 5,
    app: "mosaic-builder",
    appVersion: inp.appVersion,
    createdAt: inp.createdAt ?? stamp,
    modifiedAt: stamp,
    canvas: inp.canvas,
    state: {
      ...inp.state,
      pool: inp.state.pool.map(savedImage),
    } as MosaicFileV5["state"],
    ...(folders.length > 0 ? { folders } : {}),
  };
}

/** Without what is read from the file again when the project is opened. */
function savedImage({
  stamp: _stamp,
  printScale: _printScale,
  realPath: _realPath,
  ...item
}: ImagePoolItem): ImagePoolItem {
  return item;
}

function savedFolders({ open, expanded }: FolderSet): MosaicFolder[] {
  return open.map((path) => {
    const depth = segmentsOf(path).length;
    return {
      path,
      expanded: expanded
        .filter((e) => isSameOrInside(path, e))
        // By segments, because `e` can spell the folder in another length.
        .map((e) => segmentsOf(e).slice(depth).join("/") || "."),
    };
  });
}

/**
 * The open folders of a loaded project, whose `path` main has set to where
 * each one is now. Two of them can have come to lie in one place or in each
 * other since the save, so they are opened by the tree's own rule.
 */
export function foldersFrom(saved: readonly MosaicFolder[]): FolderSet {
  return {
    open: saved.reduce((set, f) => openFolder(set, f.path), NO_FOLDERS).open,
    // Not those of `openFolder`, which expands every folder it opens.
    expanded: saved.flatMap((f) =>
      f.expanded.flatMap((rel) => expandedPath(f.path, rel)),
    ),
  };
}

/** Nothing for a path that leads out of the folder. */
function expandedPath(folder: string, rel: string): string[] {
  if (rel === ".") return [folder];
  const sep = folder.startsWith("/") ? "/" : "\\";
  const names = rel.split(sep === "/" ? "/" : /[\\/]/);
  if (names.includes("..")) return [];
  return [(folder.endsWith(sep) ? folder : folder + sep) + names.join(sep)];
}

/**
 * Derive the `relPath` of every pool item and open folder for the .mosaic path
 * actually written. Main's job, because the renderer serializes before a Save
 * As or a first save has a path, and a wrong relPath can point at the wrong
 * file (the loader tries it before the absolute path).
 */
export function withRelPathsFor(
  file: MosaicFile,
  mosaicPath: string,
): MosaicFile {
  const baseDir = pathDirname(mosaicPath);
  const pool = file.state.pool.map((item) =>
    withRelPath(item, baseDir, item.filePath),
  );
  const next = { ...file, state: { ...file.state, pool } } as MosaicFile;
  if (next.schemaVersion !== 5 || next.folders === undefined) return next;
  const folders = next.folders.map((f) => withRelPath(f, baseDir, f.path));
  return { ...next, folders };
}

function withRelPath<T extends { relPath?: string }>(
  entry: T,
  baseDir: string,
  path: string,
): Omit<T, "relPath"> & { relPath?: string } {
  const { relPath: _stale, ...rest } = entry;
  const rel = posixRelative(baseDir, path);
  return rel !== null ? { ...rest, relPath: rel } : rest;
}

export interface FromMosaicResult {
  state: FigureState;
  canvas: { widthPx: number; heightPx: number; background: string };
}

export function fromMosaicFile(file: MosaicFile): FromMosaicResult {
  const runtimePool = file.state.pool.map((item) => {
    const {
      relPath: _relPath,
      sha256: _sha256,
      ...rest
    } = item as unknown as ImagePoolItem & {
      relPath?: string;
      sha256?: string;
    };
    return rest;
  });
  const canvas = {
    widthPx: file.canvas.widthPx,
    heightPx: file.canvas.heightPx,
    background: file.canvas.background,
  };
  // v1 files carry legacy `arrow` annotations; migrate to v2 `symbol` shape
  // before constructing runtime state. v2/v3 symbols become v5 symbols
  // verbatim; the migrator seeds fillMode/strokeStyle defaults on arrow→symbol.
  const annotations: Annotation[] =
    file.schemaVersion === 1
      ? migrateAnnotationsV1ToV2(file.state.annotations)
      : file.state.annotations;
  // v1/v2 stored letterOverrides as Record<panelId, string>. Migrate to the
  // v3 shape so all downstream code sees one type. The cast through unknown
  // is required because the validator accepts either shape on disk; the
  // discriminator here is `schemaVersion`, not the static type.
  const letterOverrides: Record<string, LetterOverride> =
    file.schemaVersion === 3 || file.schemaVersion === 5
      ? file.state.letterOverrides
      : migrateLetterOverridesV2ToV3(
          file.state.letterOverrides as unknown as Record<string, string>,
        );
  const letterPattern: FigureState["letterPattern"] =
    file.schemaVersion === 3 || file.schemaVersion === 5
      ? file.state.letterPattern
      : "uppercase";
  // Spec 11: v4+ carries `state.layout`; older versions seed a uniform layout
  // for the current rows/cols (matches pre-spec-11 behavior). v4 is rejected
  // at the validator, so only v5 is reachable here on the layout-present path.
  const layout =
    file.schemaVersion === 5
      ? file.state.layout
      : uniformLayoutFor(file.state.rows, file.state.cols);
  // v1/v2 globalStyle.letters lacks `italic`; default to false at load. We
  // spread first then overlay the missing-field default — for v3 files the
  // spread already carries italic so the overlay is a no-op.
  const baseLetters = file.state.globalStyle
    .letters as FigureState["globalStyle"]["letters"] & {
    italic?: boolean;
  };
  const globalStyle: FigureState["globalStyle"] = {
    letters: { ...baseLetters, italic: baseLetters.italic ?? false },
    scalebar: { ...file.state.globalStyle.scalebar },
  };
  const state: FigureState = {
    ...file.state,
    pool: runtimePool,
    annotations,
    letterOverrides,
    letterPattern,
    globalStyle,
    // Pre-spec-10 files lack `outerGutter`; default to true (the prior behavior).
    outerGutter: file.state.outerGutter ?? true,
    layout,
  };
  return { state, canvas };
}

/**
 * Lift the legacy `Record<panelId, string>` letter-overrides shape into the
 * v3 `Record<panelId, LetterOverride>` shape. The old string was always a
 * text override, so it lands in `LetterOverride.text`. Returns a fresh
 * object — never mutates the input.
 */
function migrateLetterOverridesV2ToV3(
  legacy: Record<string, string>,
): Record<string, LetterOverride> {
  const out: Record<string, LetterOverride> = {};
  for (const k in legacy) {
    out[k] = { text: legacy[k]! };
  }
  return out;
}

/**
 * A parsed absolute path split into its volume `root` and its `parts`.
 *
 * `root` is the volume identity used to decide whether two paths live on the
 * same volume: `"/"` for POSIX, a lower-cased drive prefix like `"c:"` for
 * Windows drive paths, or `"\\\\server\\share"` for UNC. Comparing roots for
 * equality answers "same volume?" — a different drive or share yields no
 * relative path.
 */
interface ParsedPath {
  root: string;
  parts: string[];
}

/**
 * Parse a POSIX or Windows absolute path, or return null if it isn't absolute.
 * Separators (`/` and `\`) are treated interchangeably in a Windows path; in a
 * POSIX one a backslash is an ordinary character of a name. Drive letters
 * compare case-insensitively (Windows treats `C:` and `c:` as one volume).
 * Recognized absolute forms:
 *   - POSIX:        /a/b/c
 *   - Windows drive: C:\a\b  or  C:/a/b
 *   - UNC:          \\server\share\a  or  //server/share/a
 */
function parseAbsolute(p: string): ParsedPath | null {
  // UNC: \\server\share\... — the server+share pair is the volume root.
  const unc = /^[\\/]{2}([^\\/]+)[\\/]+([^\\/]+)(.*)$/.exec(p);
  if (unc !== null) {
    const [, server, share, rest] = unc;
    return {
      // With backslashes, or `pathKey` takes it for a POSIX path.
      root: `\\\\${server!.toLowerCase()}\\${share!.toLowerCase()}`,
      parts: splitSegments(rest!),
    };
  }
  // Windows drive: C:\... or C:/...
  const drive = /^([A-Za-z]):[\\/](.*)$/.exec(p);
  if (drive !== null) {
    const [, letter, rest] = drive;
    return { root: `${letter!.toLowerCase()}:`, parts: splitSegments(rest!) };
  }
  // POSIX absolute.
  if (p.startsWith("/")) {
    return { root: "/", parts: p.split("/").filter((s) => s.length > 0) };
  }
  return null;
}

function splitSegments(p: string): string[] {
  return p.split(/[\\/]+/).filter((s) => s.length > 0);
}

/** Below its volume. */
function segmentsOf(p: string): string[] {
  return parseAbsolute(p)?.parts ?? [];
}

/**
 * Directory portion of an absolute path, preserving the original volume root.
 * Falls back to `"."` for non-absolute inputs (unreachable for save paths,
 * which always come from a native dialog).
 */
function pathDirname(p: string): string {
  const parsed = parseAbsolute(p);
  if (parsed === null) return ".";
  const dirParts = parsed.parts.slice(0, -1);
  return joinFromRoot(parsed.root, dirParts);
}

function joinFromRoot(root: string, parts: string[]): string {
  if (root === "/") return `/${parts.join("/")}`;
  // Drive (`c:`) and UNC (`\\server\share`) roots are followed by a separator.
  return `${root}/${parts.join("/")}`;
}

/**
 * Compute a forward-slash relative path from `fromDir` to `target`, or null if
 * either path isn't absolute or the two sit on different volumes (different
 * drive letter / UNC share). The result always begins with "." so it's
 * unambiguously relative ("." alone is `fromDir` itself), and always uses "/"
 * so the stored `.mosaic` form is portable (Node's `path.resolve` reads it back
 * on both platforms).
 */
function posixRelative(fromDir: string, target: string): string | null {
  const from = parseAbsolute(fromDir);
  const to = parseAbsolute(target);
  if (from === null || to === null) return null;
  // Different volume → no meaningful relative path.
  if (from.root !== to.root) return null;
  // The .mosaic file's folder and an open one can be the same in two spellings.
  const keyTo = ({ root, parts }: ParsedPath, depth: number) =>
    pathKey(joinFromRoot(root, parts.slice(0, depth)));
  let i = 0;
  while (
    i < from.parts.length &&
    i < to.parts.length &&
    keyTo(from, i + 1) === keyTo(to, i + 1)
  )
    i++;
  const ups = from.parts.slice(i).map(() => "..");
  const downs = to.parts.slice(i);
  const segs = [...ups, ...downs];
  if (segs.length === 0) return ".";
  const joined = segs.join("/");
  return joined.startsWith(".") ? joined : `./${joined}`;
}
