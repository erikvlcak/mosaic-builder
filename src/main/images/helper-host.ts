import type {
  ImageHeader,
  PreviewDto,
  PreviewResult,
  ReadFailure,
  WorkingCopyDto,
  WorkingCopyResult,
} from "../../preload/api";
import { messageOf } from "../../renderer/model/message-of";
import type { ImageMime } from "../mime";
import {
  READER_STOPPED,
  type HelperQuestion,
  type HelperRequest,
  type HelperResponse,
  type HelperResults,
} from "./helper-protocol";
import { ImageRefusedError } from "./refused";

/** The part of Electron's `UtilityProcess` used here; tests pass a fake. */
export interface HelperProcess {
  postMessage(m: HelperRequest): void;
  onMessage(cb: (m: HelperResponse) => void): void;
  onExit(cb: () => void): void;
}

/** Rejects with `ImageRefusedError`, which has the reason. */
export type ProbeImage = (
  filePath: string,
  mime: ImageMime,
) => Promise<ImageHeader>;

/** All reject with `ImageRefusedError`, also when the helper dies. */
export interface ImageHelper {
  probe: ProbeImage;
  loadCopy(filePath: string, mime: ImageMime): Promise<WorkingCopyDto>;
  /** The preview fits in `maxPx` × `maxPx`. */
  preview(
    filePath: string,
    mime: ImageMime,
    maxPx: number,
  ): Promise<PreviewDto>;
}

interface CurrentRequest {
  id: number;
  resolve(result: HelperResponse & { ok: true }): void;
  reject(err: ImageRefusedError): void;
}

/**
 * One request at a time: that bounds the helper's memory to one image, and a
 * crash then costs only the image being read. A failed request is not tried
 * again, because a file that crashes sharp would crash the next helper too.
 */
export function createImageHelper(fork: () => HelperProcess): ImageHelper {
  // Forked by the first request: this runs before `app` is ready, and
  // `utilityProcess.fork` works only after.
  let running: HelperProcess | null = null;
  let current: CurrentRequest | null = null;
  let lastId = 0;
  let queue: Promise<void> = Promise.resolve();

  /** Lets go of the request too, which would otherwise keep its copy alive. */
  function takeCurrent(): CurrentRequest | null {
    const taken = current;
    current = null;
    return taken;
  }

  function failCurrent(): void {
    takeCurrent()?.reject(new ImageRefusedError("refused", READER_STOPPED));
  }

  function start(): HelperProcess {
    const started = fork();
    started.onMessage((m) => {
      // A dead helper's last answer can arrive after its exit.
      if (m.id !== current?.id) return;
      const request = takeCurrent();
      if (m.ok) request?.resolve(m);
      else request?.reject(new ImageRefusedError(m.code, m.reason));
    });
    started.onExit(() => {
      running = null;
      failCurrent();
    });
    return started;
  }

  function ask<K extends keyof HelperResults>(
    question: HelperQuestion & { kind: K },
  ): Promise<HelperResults[K]> {
    const answer = queue.then(
      () =>
        new Promise<HelperResults[K]>((resolve, reject) => {
          const id = ++lastId;
          current = {
            id,
            // The id matched, so this is the answer to this kind of request.
            resolve: (m) => resolve(m.result as HelperResults[K]),
            reject,
          };
          try {
            running ??= start();
            running.postMessage({ ...question, id });
          } catch (err) {
            console.error("The image reader can't be reached:", err);
            failCurrent();
          }
        }),
    );
    // The chain keeps no results: a copy is up to 16 MB.
    const done = (): void => {};
    queue = answer.then(done, done);
    return answer;
  }

  return {
    probe: (filePath, mime) => ask({ kind: "probe", filePath, mime }),
    loadCopy: (filePath, mime) => ask({ kind: "copy", filePath, mime }),
    preview: (filePath, mime, maxPx) =>
      ask({ kind: "preview", filePath, mime, maxPx }),
  };
}

/** Never rejects: a rejection loses its class and code over IPC. */
export async function loadWorkingCopy(
  helper: ImageHelper,
  filePath: string,
  mime: ImageMime,
): Promise<WorkingCopyResult> {
  try {
    return { ok: true, copy: await helper.loadCopy(filePath, mime) };
  } catch (err) {
    return notRead(err);
  }
}

/** Never rejects, like `loadWorkingCopy`. */
export async function loadPreview(
  helper: ImageHelper,
  filePath: string,
  mime: ImageMime,
  maxPx: number,
): Promise<PreviewResult> {
  try {
    return { ok: true, preview: await helper.preview(filePath, mime, maxPx) };
  } catch (err) {
    return notRead(err);
  }
}

function notRead(err: unknown): ReadFailure {
  const missing = err instanceof ImageRefusedError && err.code === "missing";
  return {
    ok: false,
    reason: missing ? "missing" : "unreadable",
    message: messageOf(err),
  };
}
