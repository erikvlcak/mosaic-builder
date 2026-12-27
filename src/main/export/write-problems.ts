import { messageOf } from "../../renderer/model/message-of";

/** Why an export's file can't be written, in the user's words. */
export const DISK_FULL = "the disk is full";
export const FOLDER_GONE = "the folder or its drive is gone";

export function isDiskFull(err: unknown): boolean {
  const { code } = (err ?? {}) as NodeJS.ErrnoException;
  if (code === "ENOSPC" || code === "EDQUOT") return true;
  // sharp has the system's words, but no code.
  return /ENOSPC|no space left/i.test(messageOf(err));
}
