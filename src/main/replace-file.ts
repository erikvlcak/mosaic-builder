import {
  chmod,
  lstat,
  open,
  realpath,
  rename as fsRename,
  stat,
} from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import { basename } from "node:path";

const WAITS_MS = [50, 100, 200, 400];

/** What Windows answers while another program holds the file. */
const HELD = new Set(["EBUSY", "EPERM", "EACCES"]);

/** A file of the user that a new one goes in the place of, if it is there. */
export interface Destination {
  /** Behind a link, which stays one: a rename would replace the link itself. */
  path: string;
  /** The permissions of the file that is there. */
  mode?: number;
}

/**
 * Throws for a file that is write-protected: a rename asks only for access to
 * the folder, so it would replace that too.
 */
export async function findDestination(target: string): Promise<Destination> {
  let path = target;
  try {
    // Only a link: on Windows `realpath` also turns a mapped drive into its
    // server's address.
    if ((await lstat(target)).isSymbolicLink()) path = await realpath(target);
  } catch {
    return { path: target };
  }
  try {
    await (await open(path, "r+")).close();
  } catch (err) {
    // Another program holds it, which can pass until the rename.
    if (codeOf(err) !== "EBUSY") {
      throw new Error(`${basename(target)} is write-protected`);
    }
  }
  return { path, mode: (await stat(path)).mode & 0o777 };
}

/**
 * Renames `from` over the destination. On Windows a virus scanner or a sync
 * folder can hold a file for a moment, so a refusal is only believed after
 * about a second.
 */
export async function replaceFile(
  from: string,
  { path, mode }: Destination,
  rename: (from: string, to: string) => Promise<void> = fsRename,
): Promise<void> {
  if (mode !== undefined) await chmod(from, mode);
  for (const ms of WAITS_MS) {
    try {
      return await rename(from, path);
    } catch (err) {
      if (!HELD.has(codeOf(err) ?? "")) throw err;
      await wait(ms);
    }
  }
  return rename(from, path);
}

export function codeOf(err: unknown): string | undefined {
  return (err as NodeJS.ErrnoException).code;
}
