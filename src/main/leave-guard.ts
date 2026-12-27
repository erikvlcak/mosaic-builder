import type { BrowserWindow, WebContents } from "electron";
import { APP_EVENTS, type TabSummary } from "../preload/api";

/** Electron itself gives a page this long to answer a close. */
const ANSWER_MS = 5000;

export type GuardedWindow = Pick<
  BrowserWindow,
  "on" | "close" | "destroy" | "isDestroyed"
> & {
  webContents: Pick<
    WebContents,
    "on" | "send" | "reload" | "executeJavaScript"
  >;
};

export interface Question {
  message: string;
  detail: string;
  buttons: string[];
  defaultId: number;
  cancelId: number;
}

export interface LeaveGuardDeps {
  /** The number of the button. Aborting takes the question back: `cancelId`. */
  ask: (question: Question, signal: AbortSignal) => Promise<number>;
  quit: () => void;
  devUrl?: string | undefined;
}

export interface LeaveGuard {
  /** The open tabs, each time they change. */
  setTabs: (tabs: readonly TabSummary[]) => void;
  /** The app is quitting, so the next close is a part of that. */
  quitting: () => void;
  /** The page has saved or discarded every unsaved tab. */
  leave: () => void;
}

/**
 * Lets no window with unsaved tabs go before the user was asked. The page does
 * the asking, tab by tab; for a page that can't, because it hangs or crashed,
 * this does.
 */
export function createLeaveGuard(
  window: GuardedWindow,
  { ask, quit, devUrl }: LeaveGuardDeps,
): LeaveGuard {
  const page = window.webContents;
  let tabs: readonly TabSummary[] = [];
  let allowClose = false;
  // Holding a close cancels the quit it came from, so `quitAfterClose` keeps
  // it for `leave` (B14).
  let isQuitting = false;
  let quitAfterClose = false;
  let hangQuestion: AbortController | null = null;

  const hasUnsaved = (): boolean => tabs.some((t) => t.dirty);

  function hold(event: { preventDefault: () => void }, quits: boolean): void {
    if (allowClose || !hasUnsaved()) return;
    event.preventDefault();
    quitAfterClose = quits;
    isQuitting = false;
    page.send(APP_EVENTS.beforeClose);
    void offerWayOutUnlessPageAnswers();
  }

  /** Never settles while the page hangs. */
  const pageAnswers = (): Promise<void> =>
    page.executeJavaScript("0").then(
      () => undefined,
      () => undefined,
    );

  async function offerWayOutUnlessPageAnswers(): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const hangs = await Promise.race([
      pageAnswers().then(() => false),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(true), ANSWER_MS);
      }),
    ]);
    clearTimeout(timer);
    if (hangs) await offerWayOut();
  }

  async function offerWayOut(): Promise<void> {
    if (hangQuestion !== null || window.isDestroyed()) return;
    const question = new AbortController();
    hangQuestion = question;
    void pageAnswers().then(() => question.abort());
    const unsaved = hasUnsaved();
    const choice = await ask(
      {
        message: "The window doesn't answer.",
        detail: unsaved
          ? "You can wait for it. If you close it now, the changes that weren't saved are lost."
          : "You can wait for it, or close it.",
        buttons: ["Wait", unsaved ? "Close Without Saving" : "Close"],
        defaultId: 0,
        cancelId: 0,
      },
      question.signal,
    );
    hangQuestion = null;
    if (choice !== 1 || window.isDestroyed()) return;
    const quits = quitAfterClose || isQuitting;
    window.destroy();
    if (quits) quit();
  }

  async function offerRestart(lost: boolean): Promise<void> {
    const choice = await ask(
      {
        message: "The window stopped working.",
        detail: lost
          ? "The changes that weren't saved are lost."
          : "Nothing unsaved was open.",
        buttons: ["Start Again", "Quit"],
        defaultId: 0,
        cancelId: 0,
      },
      new AbortController().signal,
    );
    if (choice === 1) quit();
    else if (!window.isDestroyed()) page.reload();
  }

  window.on("close", (event) => hold(event, isQuitting));

  // Windows shuts down, restarts or signs the user out. None of these closes
  // the window or quits the app: Windows just ends it.
  window.on("query-session-end", (event) => hold(event, true));

  window.on("unresponsive", () => void offerWayOut());

  page.on("render-process-gone", (_event, { reason }) => {
    const lost = hasUnsaved();
    // A dead page can't ask, and must not hold the window.
    tabs = [];
    quitAfterClose = false;
    hangQuestion?.abort();
    if (reason !== "clean-exit" && !window.isDestroyed()) {
      void offerRestart(lost);
    }
  });

  // Its own address too: that is a reload, which drops the tabs as well.
  page.on("will-navigate", (event) => {
    if (devUrl === undefined || !isSameOrigin(event.url, devUrl)) {
      event.preventDefault();
    }
  });

  return {
    setTabs: (next) => {
      tabs = next;
    },
    quitting: () => {
      isQuitting = true;
    },
    leave: () => {
      allowClose = true;
      if (quitAfterClose) quit();
      else window.close();
    },
  };
}

function isSameOrigin(a: string, b: string): boolean {
  return new URL(a).origin === new URL(b).origin;
}
