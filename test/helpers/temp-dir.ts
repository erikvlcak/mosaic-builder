import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll } from "vitest";

/**
 * A folder for the tests of a file or a `describe` block, removed after them.
 * Gives what turns a name into a path inside it; usable once the tests run.
 */
export function tempDir(name: string): (file?: string) => string {
  let dir: string;
  beforeAll(async () => {
    // A Mac's own temporary folder is a link, and Windows shortens its name.
    dir = await realpath(await mkdtemp(path.join(tmpdir(), `mosaic-${name}-`)));
  });
  afterAll(async () => {
    // Windows holds a file for a moment after the program using it has ended.
    await rm(dir, { recursive: true, force: true, maxRetries: 10 });
  });
  return (file = "") => path.join(dir, file);
}
