import { samePath } from "../../renderer/model/paths";
import type { RefusedServer } from "../servers";
import type { Disk } from "./disk";

/**
 * Whether `target` is one of the files, through links and other spellings too.
 * One on a server that may not be asked is compared by its path alone.
 */
export async function isOneOf(
  files: readonly string[],
  target: string,
  disk: Disk,
  refused: RefusedServer = () => null,
): Promise<boolean> {
  const real = (file: string) =>
    refused(file) === null
      ? disk.realPath(file).catch(() => file)
      : Promise.resolve(file);
  const [wanted, others] = await Promise.all([
    real(target),
    Promise.all(files.map(real)),
  ]);
  return others.some((other) => samePath(other, wanted));
}
