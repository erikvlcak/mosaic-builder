import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createLeaveGuard,
  type GuardedWindow,
  type Question,
} from "../../src/main/leave-guard";
import { APP_EVENTS } from "../../src/preload/api";

const TAB = { id: "a", title: "fig", canUndo: false, canRedo: false };
const UNSAVED = [{ ...TAB, dirty: true }];
const SAVED = [{ ...TAB, dirty: false }];

class FakePage extends EventEmitter {
  answers = true;
  send = vi.fn();
  reload = vi.fn();
  private waiting: (() => void)[] = [];
  executeJavaScript(): Promise<void> {
    if (this.answers) return Promise.resolve();
    return new Promise((resolve) => this.waiting.push(resolve));
  }
  recover(): void {
    this.answers = true;
    this.waiting.forEach((resolve) => resolve());
  }
}

class FakeWindow extends EventEmitter {
  webContents = new FakePage();
  gone = false;
  isDestroyed = (): boolean => this.gone;
  close = vi.fn(() => this.leave("close"));
  destroy = vi.fn(() => {
    this.gone = true;
    this.emit("closed");
  });
  /** Whether the window lets it happen. */
  leave(event: string): boolean {
    let held = false;
    this.emit(event, { preventDefault: () => (held = true) });
    return !held;
  }
}

function setUp({ devUrl }: { devUrl?: string } = {}) {
  const window = new FakeWindow();
  const quit = vi.fn();
  const asked: (Question & { signal: AbortSignal })[] = [];
  let answer: (button: number) => void = () => {};
  const guard = createLeaveGuard(window as unknown as GuardedWindow, {
    quit,
    devUrl,
    ask: (question, signal) => {
      asked.push({ ...question, signal });
      return new Promise((resolve) => {
        answer = resolve;
        signal.addEventListener("abort", () => resolve(question.cancelId));
      });
    },
  });
  const choose = async (label: string): Promise<void> => {
    answer(asked.at(-1)!.buttons.indexOf(label));
    await vi.advanceTimersByTimeAsync(0);
  };
  return { window, page: window.webContents, guard, quit, asked, choose };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("closing the window", () => {
  it("is free while nothing is unsaved", () => {
    const { window, page, guard } = setUp();
    guard.setTabs(SAVED);
    expect(window.leave("close")).toBe(true);
    expect(page.send).not.toHaveBeenCalled();
  });

  it("waits for the page to ask about unsaved tabs, then closes", () => {
    const { window, page, guard, quit } = setUp();
    guard.setTabs(UNSAVED);
    expect(window.leave("close")).toBe(false);
    expect(page.send).toHaveBeenCalledWith(APP_EVENTS.beforeClose);
    guard.leave();
    expect(window.close).toHaveBeenCalledOnce();
    expect(window.close).toHaveReturnedWith(true);
    expect(quit).not.toHaveBeenCalled();
  });

  it("goes on quitting after a quit that it held", () => {
    const { window, guard, quit } = setUp();
    guard.setTabs(UNSAVED);
    guard.quitting();
    expect(window.leave("close")).toBe(false);
    guard.leave();
    expect(quit).toHaveBeenCalledOnce();
  });

  it("forgets a quit that was canceled", () => {
    const { window, guard, quit } = setUp();
    guard.setTabs(UNSAVED);
    guard.quitting();
    window.leave("close");
    window.leave("close");
    guard.leave();
    expect(quit).not.toHaveBeenCalled();
  });
});

describe("the end of the Windows session", () => {
  it("is held for unsaved tabs, and the app quits once they are resolved", () => {
    const { window, page, guard, quit } = setUp();
    guard.setTabs(UNSAVED);
    expect(window.leave("query-session-end")).toBe(false);
    expect(page.send).toHaveBeenCalledWith(APP_EVENTS.beforeClose);
    guard.leave();
    expect(quit).toHaveBeenCalledOnce();
  });

  it("isn't held while nothing is unsaved", () => {
    const { window, guard } = setUp();
    guard.setTabs(SAVED);
    expect(window.leave("query-session-end")).toBe(true);
  });
});

describe("a page that hangs", () => {
  async function closeWhileHanging() {
    const all = setUp();
    all.guard.setTabs(UNSAVED);
    all.page.answers = false;
    all.window.leave("close");
    await vi.advanceTimersByTimeAsync(5000);
    return all;
  }

  it("is no matter while the page answers", async () => {
    const { window, guard, asked } = setUp();
    guard.setTabs(UNSAVED);
    window.leave("close");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toEqual([]);
  });

  it("can be closed without saving", async () => {
    const { window, asked, choose, quit } = await closeWhileHanging();
    expect(asked).toMatchObject([
      {
        message: "The window doesn't answer.",
        buttons: ["Wait", "Close Without Saving"],
        defaultId: 0,
        cancelId: 0,
      },
    ]);
    await choose("Close Without Saving");
    expect(window.destroy).toHaveBeenCalledOnce();
    expect(quit).not.toHaveBeenCalled();
  });

  it("ends the app when the user was quitting", async () => {
    const { window, page, guard, quit, choose } = setUp();
    guard.setTabs(UNSAVED);
    page.answers = false;
    guard.quitting();
    window.leave("close");
    await vi.advanceTimersByTimeAsync(5000);
    await choose("Close Without Saving");
    expect(quit).toHaveBeenCalledOnce();
  });

  it("can be waited for", async () => {
    const { window, choose } = await closeWhileHanging();
    await choose("Wait");
    expect(window.destroy).not.toHaveBeenCalled();
  });

  it("takes the question back when the page answers again", async () => {
    const { window, page, asked } = await closeWhileHanging();
    page.recover();
    await vi.advanceTimersByTimeAsync(0);
    expect(asked[0]!.signal.aborted).toBe(true);
    expect(window.destroy).not.toHaveBeenCalled();
  });

  it("asks once at a time, also when Electron notices the hang itself", async () => {
    const { window, asked, choose } = await closeWhileHanging();
    window.emit("unresponsive");
    expect(asked).toHaveLength(1);
    await choose("Wait");
    window.emit("unresponsive");
    expect(asked).toHaveLength(2);
  });

  it("speaks of no lost work when all is saved", () => {
    const { window, page, guard, asked } = setUp();
    guard.setTabs(SAVED);
    page.answers = false;
    window.emit("unresponsive");
    expect(asked[0]!.buttons).toEqual(["Wait", "Close"]);
  });
});

describe("a page that crashed", () => {
  const crash = (page: FakePage, reason = "crashed"): boolean =>
    page.emit("render-process-gone", {}, { reason });

  it("is started again on request", async () => {
    const { page, guard, asked, choose } = setUp();
    guard.setTabs(UNSAVED);
    crash(page);
    expect(asked).toMatchObject([
      {
        message: "The window stopped working.",
        detail: "The changes that weren't saved are lost.",
        buttons: ["Start Again", "Quit"],
      },
    ]);
    await choose("Start Again");
    expect(page.reload).toHaveBeenCalledOnce();
  });

  it("can end the app", async () => {
    const { page, quit, choose } = setUp();
    crash(page);
    await choose("Quit");
    expect(quit).toHaveBeenCalledOnce();
    expect(page.reload).not.toHaveBeenCalled();
  });

  it("holds no close, because it can't ask", () => {
    const { window, page, guard } = setUp();
    guard.setTabs(UNSAVED);
    crash(page);
    expect(window.leave("close")).toBe(true);
  });

  it("isn't one that ended in the normal way", () => {
    const { page, asked } = setUp();
    crash(page, "clean-exit");
    expect(asked).toEqual([]);
  });

  it("takes back the question about the hang before it", async () => {
    const { window, page, asked } = setUp();
    page.answers = false;
    window.emit("unresponsive");
    crash(page);
    await vi.advanceTimersByTimeAsync(0);
    expect(asked[0]!.signal.aborted).toBe(true);
    expect(asked[1]!.message).toBe("The window stopped working.");
  });
});

describe("another address", () => {
  const goesTo = (page: FakePage, url: string): boolean => {
    let held = false;
    page.emit("will-navigate", { url, preventDefault: () => (held = true) });
    return !held;
  };

  it("is refused, the app's own page included", () => {
    const { page } = setUp();
    expect(goesTo(page, "https://example.invalid/")).toBe(false);
    expect(goesTo(page, "file:///app/index.html")).toBe(false);
  });

  it("lets the dev server load its page again", () => {
    const { page } = setUp({ devUrl: "http://localhost:5173/" });
    expect(goesTo(page, "http://localhost:5173/")).toBe(true);
    expect(goesTo(page, "http://localhost:51730/")).toBe(false);
  });
});
