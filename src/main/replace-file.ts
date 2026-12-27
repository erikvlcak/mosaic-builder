import { rename as fsRename } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";

const WAITS_MS = [50, 100, 200, 400];

/** What Windows answers while another program holds the file. */
const HELD = new Set(["EBUSY", "EPERM", "EACCES"]);

/**
 * Renames `from` over `to`. On Windows a virus scanner or a sync folder can
 * hold a file for a moment, so a refusal is only believed after about a second.
 */
export async function replaceFile(
  from: string,
  to: string,
  rename: (from: string, to: string) => Promise<void> = fsRename,
): Promise<void> {
  for (const ms of WAITS_MS) {
    try {
      return await rename(from, to);
    } catch (err) {
      if (!HELD.has((err as NodeJS.ErrnoException).code ?? "")) throw err;
      await wait(ms);
    }
  }
  return rename(from, to);
}
