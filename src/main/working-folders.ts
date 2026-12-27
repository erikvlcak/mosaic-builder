import { mkdtemp, readdir, rm } from "node:fs/promises";
import path from "node:path";

/** With the number of the process that made it. */
const OURS = /^mosaic-(?:export|picture)-(\d+)-/;

/** For files that are only needed for a moment. Whoever makes it removes it. */
export function makeWorkingFolder(
  tempDir: string,
  use: "export" | "picture",
): Promise<string> {
  return mkdtemp(path.join(tempDir, `mosaic-${use}-${process.pid}-`));
}

/**
 * A crash or a Force Quit leaves gigabytes behind, and Windows never empties
 * its temporary folder. Never rejects.
 */
export async function removeLeftovers(tempDir: string): Promise<void> {
  const names = await readdir(tempDir).catch(() => []);
  for (const name of names) {
    const pid = OURS.exec(name)?.[1];
    // In development two copies of the app can run.
    if (pid === undefined || isRunning(Number(pid))) continue;
    await rm(path.join(tempDir, name), { recursive: true, force: true }).catch(
      (err: unknown) => console.error("A leftover can't be removed:", err),
    );
  }
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // Somebody else's process.
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}
