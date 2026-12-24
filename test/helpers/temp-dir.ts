import { mkdtemp, rm } from "node:fs/promises";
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
    dir = await mkdtemp(path.join(tmpdir(), `mosaic-${name}-`));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  return (file = "") => path.join(dir, file);
}
