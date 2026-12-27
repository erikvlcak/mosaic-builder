import { readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { listFolder } from "../folders/list-folder";
import { findDestination, replaceFile } from "../replace-file";

export interface FoundOnDisk {
  kind: "file" | "folder" | "other";
  bytes: number;
  mtimeMs: number;
}

/**
 * What the app does with files that can lie on any drive. A call to a network
 * drive that is gone may never end, and Node has only four threads for them, so
 * main goes through `createDiskHost`. These run in its process, and in tests.
 */
export const onDisk = {
  async stat(path: string): Promise<FoundOnDisk> {
    const found = await stat(path);
    let kind: FoundOnDisk["kind"] = "other";
    if (found.isFile()) kind = "file";
    else if (found.isDirectory()) kind = "folder";
    return { kind, bytes: found.size, mtimeMs: found.mtimeMs };
  },
  listFolder,
  realPath: (path: string): Promise<string> => realpath(path),
  readText: (path: string): Promise<string> => readFile(path, "utf8"),
  /** Rejects when something is there already. */
  writeNew: (path: string, text: string, mode?: number): Promise<void> =>
    writeFile(path, text, {
      flag: "wx",
      ...(mode === undefined ? {} : { mode }),
    }),
  findDestination,
  replaceFile: (
    from: string,
    to: Awaited<ReturnType<typeof findDestination>>,
  ): Promise<void> => replaceFile(from, to),
  /** Of a file or a folder. Fine when it is gone already. */
  remove: (path: string): Promise<void> =>
    rm(path, { recursive: true, force: true }),
};

export type Disk = typeof onDisk;
