import { realpath } from "node:fs/promises";
import { samePath } from "../renderer/model/paths";

/** Where a path really leads, or undefined when it is that place itself. */
export async function realPathOf(
  filePath: string,
): Promise<string | undefined> {
  try {
    const real = await realpath(filePath);
    return samePath(real, filePath) ? undefined : real;
  } catch {
    // Some drives of Windows can't tell. Then the path is all there is.
    return undefined;
  }
}
