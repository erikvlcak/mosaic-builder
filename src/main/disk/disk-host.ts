import path from "node:path";
import type { Disk } from "./disk";
import type { DiskAnswer, DiskRequest } from "./disk-protocol";
import { DriveSilentError } from "./silent";

/** The part of Electron's `UtilityProcess` used here; tests pass a fake. */
export interface DiskProcess {
  postMessage(r: DiskRequest): void;
  onMessage(cb: (a: DiskAnswer) => void): void;
  onExit(cb: () => void): void;
  kill(): void;
}

/** A sleeping disk takes about ten seconds to start. */
const LIMIT_MS = 20_000;
/** For what lies beside something that has just not answered. */
const SHORT_LIMIT_MS = 2_000;
/** It only finds a second name of a file, and Save waits for it. */
const REAL_PATH_LIMIT_MS = 3_000;

/** Each one keeps a thread until the drive answers, if it ever does. */
const MAX_HANGING = 32;
/** For `UV_THREADPOOL_SIZE`: enough for all that hang and as many others. */
export const DISK_THREADS = 2 * MAX_HANGING;

interface Question {
  path: string;
  /** Its time is over, and nobody waits for it any more. */
  hangs: boolean;
  settle(answer: DiskAnswer): void;
  reject(err: Error): void;
}

interface Running {
  process: DiskProcess;
  questions: Map<number, Question>;
}

/**
 * The disk, through a process of its own: a call that hangs can't be ended, but
 * a process can. All of them reject with a `DriveSilentError` in the end.
 */
export function createDiskHost(fork: () => DiskProcess): Disk {
  let running: Running | null = null;
  let lastId = 0;

  function start(): Running {
    const started: Running = { process: fork(), questions: new Map() };
    started.process.onMessage((answer) => {
      const question = started.questions.get(answer.id);
      started.questions.delete(answer.id);
      question?.settle(answer);
    });
    started.process.onExit(() => leave(started));
    return started;
  }

  function leave(left: Running): void {
    if (running === left) running = null;
    for (const question of left.questions.values()) {
      question.reject(new Error("the disk reader stopped"));
    }
    left.questions.clear();
  }

  function limitFor(call: keyof Disk, asked: string): number {
    const hanging = [...(running?.questions.values() ?? [])].filter(
      (question) => question.hangs,
    );
    if (hanging.some((question) => areNear(question.path, asked))) {
      return SHORT_LIMIT_MS;
    }
    return call === "realPath" ? REAL_PATH_LIMIT_MS : LIMIT_MS;
  }

  function giveUp(on: Running, question: Question): void {
    question.hangs = true;
    question.reject(new DriveSilentError());
    const all = [...on.questions.values()];
    if (all.filter((q) => q.hangs).length < MAX_HANGING) return;
    // Its end can take as long as the calls do.
    on.process.kill();
    leave(on);
  }

  function ask(call: keyof Disk, args: unknown[]): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const asked = String(args[0]);
      const limit = limitFor(call, asked);
      const on = (running ??= start());
      const id = ++lastId;
      const timer = setTimeout(() => giveUp(on, question), limit);
      const question: Question = {
        path: asked,
        hangs: false,
        settle: (answer) => {
          clearTimeout(timer);
          if (answer.ok) resolve(answer.result);
          else {
            const { message, code } = answer;
            reject(Object.assign(new Error(message), { code }));
          }
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      };
      on.questions.set(id, question);
      on.process.postMessage({ id, call, args });
    });
  }

  const through =
    <K extends keyof Disk>(call: K) =>
    (...args: Parameters<Disk[K]>) =>
      ask(call, args) as ReturnType<Disk[K]>;
  return {
    stat: through("stat"),
    listFolder: through("listFolder"),
    realPath: through("realPath"),
    readText: through("readText"),
    writeNew: through("writeNew"),
    findDestination: through("findDestination"),
    replaceFile: through("replaceFile"),
    remove: through("remove"),
  };
}

/** In one folder, or one of them is the folder of the other. */
function areNear(a: string, b: string): boolean {
  const [inA, inB] = [path.dirname(a), path.dirname(b)];
  return a === b || inA === inB || a === inB || b === inA;
}
