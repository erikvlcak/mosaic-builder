// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { PreviewResult } from "../../src/preload/api";
import { usePreview } from "../../src/renderer/hooks/usePreview";
import {
  createPreviewStore,
  type Preview,
  type PreviewSource,
} from "../../src/renderer/image/preview-store";

beforeEach(() => {
  // jsdom has neither.
  Object.assign(URL, {
    createObjectURL: () => "blob:1",
    revokeObjectURL: () => {},
  });
});

/** New on every call, as a row's is on every render. */
function source(path = "/x/a.png", mtimeMs = 1): PreviewSource {
  return { path, mime: "image/png", stamp: { bytes: 10, mtimeMs } };
}

function setup(first: PreviewSource | null) {
  const answers: ((result: PreviewResult) => void)[] = [];
  const load = vi.fn(
    (_filePath: string) =>
      new Promise<PreviewResult>((resolve) => answers.push(resolve)),
  );
  const store = createPreviewStore(load);
  const want = vi.spyOn(store, "want");
  const seen: (Preview["status"] | null)[] = [];
  const view = renderHook(
    (props: { source: PreviewSource | null }) => {
      const preview = usePreview(store, props.source, "small");
      seen.push(preview?.status ?? null);
      return preview;
    },
    { initialProps: { source: first } },
  );
  return {
    ...view,
    want,
    seen,
    paths: () => load.mock.calls.map(([path]) => path),
    answer: () =>
      act(async () => {
        const webp = new Uint8Array(1);
        answers.at(-1)?.({
          ok: true,
          preview: { width: 30, height: 20, webp },
        });
        await new Promise((done) => setTimeout(done, 0));
      }),
  };
}

describe("usePreview", () => {
  it("shows the picture once it is there, and wants an equal source only once", async () => {
    const { result, rerender, want, answer } = setup(source());
    expect(result.current).toEqual({ status: "loading" });
    await answer();
    expect(result.current).toMatchObject({ status: "ready", url: "blob:1" });
    rerender({ source: source() });
    expect(want).toHaveBeenCalledTimes(1);

    rerender({ source: source("/x/a.png", 2) });
    expect(want).toHaveBeenCalledTimes(2);
  });

  it("gives null without a source, and the picture at once when the source is back", async () => {
    const { result, rerender, seen, paths, answer } = setup(source());
    await answer();
    rerender({ source: null });
    expect(result.current).toBeNull();

    seen.length = 0;
    rerender({ source: source() });
    expect(new Set(seen)).toEqual(new Set(["ready"]));
    expect(paths()).toEqual(["/x/a.png"]);
  });

  it("lets go of what it no longer shows", async () => {
    const { rerender, unmount, paths, answer } = setup(source("/x/a.png"));
    // While a is read, b waits; then c takes b's place.
    rerender({ source: source("/x/b.png") });
    rerender({ source: source("/x/c.png") });
    await answer();
    expect(paths()).toEqual(["/x/a.png", "/x/c.png"]);
    rerender({ source: source("/x/d.png") });
    unmount();
    await answer();
    expect(paths()).toEqual(["/x/a.png", "/x/c.png"]);
  });
});
