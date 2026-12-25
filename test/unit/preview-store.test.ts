import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PreviewResult } from "../../src/preload/api";
import {
  createPreviewStore,
  type PreviewSource,
} from "../../src/renderer/image/preview-store";

let revoked: string[] = [];

beforeEach(() => {
  let made = 0;
  revoked = [];
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:${++made}`);
  vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => {
    revoked.push(url);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

function file(name: string, mtimeMs = 1): PreviewSource {
  return {
    path: `/x/${name}`,
    mime: "image/png",
    stamp: { bytes: 10, mtimeMs },
  };
}

function picture(width = 1600): PreviewResult {
  // A window onto a larger buffer, as bytes over IPC can be.
  const webp = new Uint8Array([9, 1, 2, 3, 9]).subarray(1, 4);
  return { ok: true, preview: { width, height: 1200, webp } };
}

const REFUSED: PreviewResult = {
  ok: false,
  reason: "unreadable",
  message: "32-bit images are not supported",
};

function setup() {
  const asked: string[] = [];
  let settle: (result: PreviewResult | Error) => void = () => {};
  const store = createPreviewStore(
    (filePath, _mime, maxPx) =>
      new Promise((resolve, reject) => {
        asked.push(`${filePath.slice(3)} ${maxPx}`);
        settle = (result) =>
          result instanceof Error ? reject(result) : resolve(result);
      }),
  );
  return {
    store,
    asked,
    /** Answers the request that is running. */
    answer: async (result: PreviewResult | Error = picture()) => {
      settle(result);
      await new Promise((done) => setImmediate(done));
    },
  };
}

describe("createPreviewStore", () => {
  it("gives the picture with the original's size, and keeps it when nobody wants it any more", async () => {
    const { store, asked, answer } = setup();
    const listener = vi.fn();
    store.subscribe(listener);
    expect(store.get(file("a"), "small")).toEqual({ status: "loading" });
    expect(asked).toEqual([]);

    const release = store.want(file("a"), "small");
    expect(store.get(file("a"), "small")).toBe(store.get(file("a"), "small"));
    await answer();
    expect(listener).toHaveBeenCalled();
    const ready = store.get(file("a"), "small");
    if (ready.status !== "ready") throw new Error(ready.status);
    expect(ready).toMatchObject({ url: "blob:1", width: 1600, height: 1200 });
    expect(ready.blob.type).toBe("image/webp");
    expect([...new Uint8Array(await ready.blob.arrayBuffer())]).toEqual([
      1, 2, 3,
    ]);

    release();
    store.want(file("a"), "small");
    expect(store.get(file("a"), "small")).toBe(ready);
    expect(asked).toEqual(["a 112"]);
  });

  it("asks for one at a time, the oldest wish first, and large before small", async () => {
    const { store, asked, answer } = setup();
    store.want(file("a"), "small");
    store.want(file("b"), "small");
    store.want(file("c"), "large");
    store.want(file("d"), "small");
    expect(asked).toEqual(["a 112"]);
    for (let i = 0; i < 4; i++) await answer();
    expect(asked).toEqual(["a 112", "c 480", "b 112", "d 112"]);
  });

  it("doesn't ask for what nobody wants any more", async () => {
    const { store, asked, answer } = setup();
    const releaseA = store.want(file("a"), "small");
    store.want(file("b"), "small");
    const releaseB = store.want(file("b"), "small");
    const releaseC = store.want(file("c"), "small");
    releaseA();
    releaseB();
    releaseC();
    await answer();
    await answer();
    // Two rows wanted b, and one of them still does.
    expect(asked).toEqual(["a 112", "b 112"]);
    // It was being read when its row went, so its picture is kept.
    expect(store.get(file("a"), "small").status).toBe("ready");

    // A row that wanted the changed file is gone before its turn.
    store.want(file("d"), "small");
    store.want(file("a", 2), "small")();
    await answer();
    expect(asked).toEqual(["a 112", "b 112", "d 112"]);
  });

  it("asks again for a file that changed, and shows the old picture until then", async () => {
    const { store, asked, answer } = setup();
    const release = store.want(file("a", 1), "small");
    await answer(picture(100));

    release();
    store.want(file("a", 2), "small");
    expect(asked).toHaveLength(2);
    expect(store.get(file("a", 2), "small")).toMatchObject({
      url: "blob:1",
      width: 100,
    });
    expect(revoked).toEqual([]);

    await answer(picture(200));
    expect(store.get(file("a", 2), "small")).toMatchObject({
      url: "blob:2",
      width: 200,
    });
    expect(revoked).toEqual(["blob:1"]);

    // Who doesn't know the stamp takes the picture there is.
    const { path, mime } = file("a");
    store.want({ path, mime }, "small");
    expect(asked).toHaveLength(2);
  });

  it("reads a file again that changed while it was read", async () => {
    const { store, asked, answer } = setup();
    store.want(file("a", 1), "small");
    store.want(file("a", 2), "small");
    await answer(REFUSED);
    expect(store.get(file("a", 2), "small")).toEqual({ status: "loading" });
    expect(asked).toHaveLength(2);
    await answer();
    expect(store.get(file("a", 2), "small").status).toBe("ready");
  });

  it("keeps why a file has no preview, and tries again only once the file changes", async () => {
    const { store, asked, answer } = setup();
    const release = store.want(file("a", 1), "small");
    await answer(REFUSED);
    const failed = {
      status: "failed",
      message: "32-bit images are not supported",
    };
    expect(store.get(file("a", 1), "small")).toEqual(failed);

    release();
    store.want(file("a", 1), "small");
    expect(asked).toHaveLength(1);
    store.want(file("a", 2), "small");
    expect(asked).toHaveLength(2);
  });

  it("tries a file that was missing again with the next wish, since it can come back unchanged", async () => {
    const { store, asked, answer } = setup();
    const release = store.want(file("a"), "small");
    await answer({
      ok: false,
      reason: "missing",
      message: "the file is missing",
    });
    expect(store.get(file("a"), "small").status).toBe("failed");
    expect(asked).toHaveLength(1);

    release();
    store.want(file("a"), "small");
    store.want(file("a"), "small");
    await answer();
    expect(store.get(file("a"), "small").status).toBe("ready");
    expect(asked).toHaveLength(2);
  });

  it("tries what failed again when it is told to, once each time", async () => {
    const { store, asked, answer } = setup();
    const status = (name: string) => store.get(file(name), "small").status;
    store.want(file("a"), "small");
    await answer(REFUSED);
    store.want(file("b"), "small");
    await answer();
    const releaseC = store.want(file("c"), "small");
    await answer(REFUSED);
    releaseC();
    expect(asked.splice(0)).toEqual(["a 112", "b 112", "c 112"]);

    store.retryFailed();
    expect(asked).toEqual(["a 112"]);
    expect(status("a")).toBe("failed");
    await answer(REFUSED);
    expect(status("a")).toBe("failed");
    expect(asked).toEqual(["a 112"]);

    store.retryFailed();
    await answer();
    expect(status("a")).toBe("ready");
    expect(asked).toEqual(["a 112", "a 112"]);

    expect(status("c")).toBe("failed");
    store.want(file("c"), "small");
    expect(asked).toEqual(["a 112", "a 112", "c 112"]);
  });

  it("takes the answer that is on its way when it is told to try again meanwhile", async () => {
    const { store, asked, answer } = setup();
    store.want(file("a"), "large");
    store.retryFailed();
    await answer(REFUSED);
    expect(store.get(file("a"), "large").status).toBe("failed");
    expect(asked).toHaveLength(1);

    store.retryFailed();
    store.retryFailed();
    await answer();
    expect(store.get(file("a"), "large").status).toBe("ready");
    expect(asked).toHaveLength(2);
  });

  it("goes on after a request that broke", async () => {
    const { store, asked, answer } = setup();
    store.want(file("a"), "small");
    store.want(file("b"), "small");
    await answer(new Error("no answer"));
    expect(store.get(file("a"), "small")).toEqual({
      status: "failed",
      message: "the image can't be read",
    });
    expect(asked).toEqual(["a 112", "b 112"]);
  });

  it.each([
    ["small", 500],
    ["large", 20],
  ] as const)(
    "keeps the %s pictures wanted last, up to %i, and every one that is wanted now",
    async (size, limit) => {
      const { store, answer } = setup();
      const other = size === "small" ? "large" : "small";
      const show = async (name: string, which: "small" | "large" = size) => {
        const release = store.want(file(name), which);
        await answer();
        return release;
      };
      const status = (name: string) => store.get(file(name), size).status;

      (await show("other", other))();
      await show("in view");
      for (let i = 1; i < limit; i++) (await show(`f${i}`))();
      // Wanted again, so f2 is now the one nobody has wanted for longest.
      store.want(file("f1"), size)();
      expect(revoked).toEqual([]);

      (await show("one more"))();
      // "other" got the first URL, "in view" the second, f1 the third.
      expect(revoked).toEqual(["blob:4"]);
      expect(status("f2")).toBe("loading");
      expect(["in view", "f1", "f3", "one more"].map(status)).toEqual(
        Array(4).fill("ready"),
      );
    },
  );
});
