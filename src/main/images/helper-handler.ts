import {
  READER_STOPPED,
  type HelperQuestion,
  type HelperRequest,
  type HelperResponse,
  type HelperResults,
} from "./helper-protocol";
import { makePreview, makeWorkingCopy, probeImage } from "./read-image";
import { ImageRefusedError } from "./refused";

/**
 * Never rejects. An unhandled rejection only prints a warning in a
 * `utilityProcess`, so main would get no answer and this request, and every
 * one queued behind it, would wait for ever.
 */
export async function handleHelperRequest(
  req: HelperRequest,
): Promise<HelperResponse> {
  const { id } = req;
  try {
    return { id, ok: true, result: await answer(req) };
  } catch (err) {
    if (err instanceof ImageRefusedError) {
      return { id, ok: false, code: err.code, reason: err.reason };
    }
    console.error("The image reader failed:", err);
    return { id, ok: false, code: "refused", reason: READER_STOPPED };
  }
}

/** No `default`: the compiler then refuses a kind that has no answer here. */
function answer(
  question: HelperQuestion,
): Promise<HelperResults[keyof HelperResults]> {
  const { filePath, mime } = question;
  switch (question.kind) {
    case "probe":
      return probeImage(filePath, mime);
    case "copy":
      return makeWorkingCopy(filePath, mime);
    case "preview":
      return makePreview(filePath, mime, question.maxPx);
  }
}
