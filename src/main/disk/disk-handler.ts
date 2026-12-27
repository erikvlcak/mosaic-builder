import { messageOf } from "../../renderer/model/message-of";
import { codeOf } from "../replace-file";
import { onDisk } from "./disk";
import type { DiskAnswer, DiskRequest } from "./disk-protocol";

/** Never rejects: main would get no answer. */
export async function answerDisk({
  id,
  call,
  args,
}: DiskRequest): Promise<DiskAnswer> {
  try {
    // The host has checked them against the same functions.
    const run = onDisk[call] as (...args: unknown[]) => Promise<unknown>;
    return { id, ok: true, result: await run(...args) };
  } catch (err) {
    return { id, ok: false, message: messageOf(err), code: codeOf(err) };
  }
}
