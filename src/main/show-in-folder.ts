import path from "node:path";
import type { Disk } from "./disk/disk";
import { isSilent } from "./disk/silent";
import type { RefusedServer } from "./servers";

/**
 * Shows a file or folder in the system's own window, which does nothing for one
 * that is gone. Gives a sentence for the user when it can't be shown.
 */
export async function showInFolder(
  filePath: string,
  {
    refused,
    disk,
    showItem,
  }: {
    refused: RefusedServer;
    disk: Pick<Disk, "stat">;
    showItem: (filePath: string) => void;
  },
): Promise<string | null> {
  const name = path.basename(filePath);
  const server = refused(filePath);
  if (server !== null) {
    return `${name} can't be shown: it is on the server ${server}, which you haven't opened anything from.`;
  }
  try {
    await disk.stat(filePath);
  } catch (err) {
    if (isSilent(err)) {
      return `${name} can't be shown: the drive doesn't answer.`;
    }
    const { code } = err as NodeJS.ErrnoException;
    if (code === "ENOENT" || code === "ENOTDIR") {
      return `${name} is no longer in ${path.dirname(filePath)}.`;
    }
  }
  showItem(filePath);
  return null;
}
