import type { FolderListing } from "../preload/api";
import { onDisk, type Disk } from "./disk/disk";
import { missingFolders } from "./folders/list-folder";
import type { ImageHelper } from "./images/helper-host";
import { ImageRefusedError } from "./images/refused";
import type { RefusedServer } from "./servers";

/**
 * What the page asks for can come from a project file, long after that file was
 * opened, so each read asks `refused` first. What is on such a server counts as
 * missing: the user can then locate it, which is what allows the server.
 */
export function guardHelper(
  helper: ImageHelper,
  refused: RefusedServer,
): ImageHelper {
  function guarded<Rest extends unknown[], T>(
    read: (filePath: string, ...rest: Rest) => Promise<T>,
  ): (filePath: string, ...rest: Rest) => Promise<T> {
    return (filePath, ...rest) => {
      const server = refused(filePath);
      if (server === null) return read(filePath, ...rest);
      const reason = `it is on the server ${server}, which you haven't opened anything from`;
      return Promise.reject(new ImageRefusedError("missing", reason));
    };
  }
  return {
    probe: guarded(helper.probe),
    loadCopy: guarded((filePath, mime) => helper.loadCopy(filePath, mime)),
    preview: guarded((filePath, mime, maxPx) =>
      helper.preview(filePath, mime, maxPx),
    ),
  };
}

export function guardFolders(
  refused: RefusedServer,
  disk: Disk = onDisk,
): {
  /** Never rejects. */
  list(folder: string): Promise<FolderListing>;
  /** Like `missingFolders`. */
  missing(folders: readonly string[]): Promise<string[]>;
} {
  return {
    list: (folder) =>
      refused(folder) === null
        ? disk
            .listFolder(folder)
            .catch(() => ({ ok: false, reason: "unreadable" }) as const)
        : Promise.resolve({ ok: false, reason: "missing" }),
    missing: async (folders) => {
      const asked = folders.filter((folder) => refused(folder) === null);
      const missing = new Set(await missingFolders(asked, disk));
      return folders.filter(
        (folder) => refused(folder) !== null || missing.has(folder),
      );
    },
  };
}
