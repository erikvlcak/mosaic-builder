import {
  READER_STOPPED,
  type HelperRequest,
  type HelperResponse,
} from "./helper-protocol";
import { makeWorkingCopy, probeImage } from "./read-image";
import { ImageRefusedError } from "./refused";

/**
 * Never rejects. An unhandled rejection only prints a warning in a
 * `utilityProcess`, so main would get no answer and this request, and every
 * one queued behind it, would wait for ever.
 */
export async function handleHelperRequest(
  req: HelperRequest,
): Promise<HelperResponse> {
  const { id, kind, filePath, mime } = req;
  try {
    const result =
      kind === "probe"
        ? await probeImage(filePath, mime)
        : await makeWorkingCopy(filePath, mime);
    return { id, ok: true, result };
  } catch (err) {
    if (err instanceof ImageRefusedError) {
      return { id, ok: false, code: err.code, reason: err.reason };
    }
    console.error("The image reader failed:", err);
    return { id, ok: false, code: "refused", reason: READER_STOPPED };
  }
}
