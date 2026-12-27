import type {
  ImageHeader,
  PreviewDto,
  PreviewResult,
  ReadFailure,
  WorkingCopyDto,
  WorkingCopyResult,
} from "../../preload/api";
import { messageOf } from "../../renderer/model/message-of";
import type { Disk } from "../disk/disk";
import { isSilent } from "../disk/silent";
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
  kill(): void;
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
 * How long one image may take: long enough for a file that a sync folder has to
 * fetch first, and for a slow network. Past it, the drive has stopped
 * answering in the middle of the file.
 */
const LIMIT_MS = 60_000;
const SLOWEST_BYTES_PER_MS = 2_000;

/**
 * One request at a time: that bounds the helper's memory to one image, and a
 * crash then costs only the image being read. That one is tried once more,
 * because the helper can end for another reason, such as too little memory; a
 * second time it is the file.
 *
 * `stat` comes first, outside the queue: a drive that is gone hangs there, and
 * holds up nothing else.
 */
export function createImageHelper(
  fork: () => HelperProcess,
  stat: Disk["stat"],
): ImageHelper {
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

  function failCurrent(reason: string): void {
    takeCurrent()?.reject(new ImageRefusedError("unread", reason));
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
      // One that was given up can end long after the next one started.
      if (running !== started) return;
      running = null;
      failCurrent(READER_STOPPED);
    });
    return started;
  }

  function giveUp(): void {
    // Its end can take as long as the read does.
    running?.kill();
    running = null;
    failCurrent("it took too long to read");
  }

  async function attempt<K extends keyof HelperResults>(
    question: HelperQuestion & { kind: K },
    limitMs: number,
  ): Promise<HelperResults[K]> {
    const timer = setTimeout(giveUp, limitMs);
    try {
      return await new Promise<HelperResults[K]>((resolve, reject) => {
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
          failCurrent(READER_STOPPED);
        }
      });
    } finally {
      clearTimeout(timer);
    }
  }

  async function ask<K extends keyof HelperResults>(
    question: HelperQuestion & { kind: K },
  ): Promise<HelperResults[K]> {
    const limitMs =
      LIMIT_MS + (await sizeOf(question.filePath)) / SLOWEST_BYTES_PER_MS;
    const answer = queue.then(() =>
      attempt<K>(question, limitMs).catch((err: unknown) => {
        const { reason } = err as ImageRefusedError;
        if (reason !== READER_STOPPED) throw err;
        return attempt<K>(question, limitMs);
      }),
    );
    // The chain keeps no results: a copy is up to 16 MB.
    const done = (): void => {};
    queue = answer.then(done, done);
    return answer;
  }

  async function sizeOf(filePath: string): Promise<number> {
    let found: Awaited<ReturnType<Disk["stat"]>>;
    try {
      found = await stat(filePath);
    } catch (err) {
      if (isSilent(err)) throw new ImageRefusedError("unread", messageOf(err));
      // The helper has the user's words for everything else.
      return 0;
    }
    // Reading a pipe or a device may never end.
    if (found.kind !== "file") {
      throw new ImageRefusedError("refused", "it is not a file");
    }
    return found.bytes;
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
