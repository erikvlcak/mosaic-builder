import { stat } from "node:fs/promises";
import type { FileStamp } from "../preload/api";

export async function fileStamp(filePath: string): Promise<FileStamp> {
  const { size, mtimeMs } = await stat(filePath);
  return { bytes: size, mtimeMs };
}
