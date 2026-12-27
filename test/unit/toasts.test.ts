// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useToasts, MAX_TOASTS } from "../../src/renderer/hooks/useToasts";

describe("useToasts", () => {
  it("auto-dismisses after the TTL", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useToasts(5000));
    act(() => {
      result.current.push({ kind: "info", message: "done" });
    });
    expect(result.current.toasts.length).toBe(1);
    act(() => {
      vi.advanceTimersByTime(4999);
    });
    expect(result.current.toasts.length).toBe(1);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.toasts.length).toBe(0);
    vi.useRealTimers();
  });

  it("caps the tray at MAX_TOASTS, evicting the oldest (4.3)", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useToasts(5000));
    act(() => {
      for (let i = 0; i < MAX_TOASTS + 3; i++) {
        result.current.push({ kind: "info", message: `m${i}` });
      }
    });
    expect(result.current.toasts.length).toBe(MAX_TOASTS);
    // The three oldest (m0, m1, m2) were evicted; the newest survive.
    expect(result.current.toasts[0]?.message).toBe("m3");
    expect(result.current.toasts.at(-1)?.message).toBe(`m${MAX_TOASTS + 2}`);
    // Evicted toasts' timers were cleared: advancing past TTL doesn't throw
    // or double-dismiss, and the surviving count is stable until TTL.
    act(() => {
      vi.advanceTimersByTime(4999);
    });
    expect(result.current.toasts.length).toBe(MAX_TOASTS);
    vi.useRealTimers();
  });

  it("dismiss(id) removes a specific toast immediately", () => {
    const { result } = renderHook(() => useToasts(5000));
    let id1 = "";
    act(() => {
      id1 = result.current.push({ kind: "info", message: "a" });
    });
    act(() => {
      result.current.push({ kind: "info", message: "b" });
    });
    expect(result.current.toasts.length).toBe(2);
    act(() => result.current.dismiss(id1));
    expect(result.current.toasts.length).toBe(1);
    expect(result.current.toasts[0]?.message).toBe("b");
  });

  it.each(["error", "warning"] as const)(
    "an %s stays until it is dismissed, however many others come",
    (kind) => {
      vi.useFakeTimers();
      const { result } = renderHook(() => useToasts(5000));
      const messages = () => result.current.toasts.map((t) => t.message);
      act(() => {
        result.current.push({ kind, message: "why" });
        for (let i = 0; i < MAX_TOASTS + 3; i++) {
          result.current.push({ kind: "success", message: `saved ${i}` });
        }
      });
      expect(messages()).toHaveLength(MAX_TOASTS);
      expect(messages()[0]).toBe("why");
      act(() => {
        vi.advanceTimersByTime(60_000);
      });
      expect(messages()).toEqual(["why"]);
      act(() => result.current.dismiss(result.current.toasts[0]!.id));
      expect(messages()).toEqual([]);
      vi.useRealTimers();
    },
  );

  it("shows the newest message also among many that stay", () => {
    const { result } = renderHook(() => useToasts(5000));
    act(() => {
      for (let i = 0; i < MAX_TOASTS + 1; i++) {
        result.current.push({ kind: "error", message: `why ${i}` });
      }
      result.current.push({ kind: "success", message: "saved" });
    });
    expect(result.current.toasts).toHaveLength(MAX_TOASTS + 2);
    expect(result.current.toasts.at(-1)?.message).toBe("saved");
  });

  it("the same words are there once, as the newest message", () => {
    const { result } = renderHook(() => useToasts(5000));
    act(() => {
      result.current.push({ kind: "error", message: "a" });
      result.current.push({ kind: "error", message: "b" });
      result.current.push({ kind: "error", message: "a" });
    });
    expect(result.current.toasts.map((t) => t.message)).toEqual(["b", "a"]);
  });

  it("no message goes while they are held, and each has its time again after", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useToasts(5000));
    act(() => {
      result.current.push({ kind: "info", message: "a" });
    });
    act(() => {
      vi.advanceTimersByTime(4000);
      result.current.hold(true);
      result.current.push({ kind: "info", message: "b" });
      vi.advanceTimersByTime(60_000);
    });
    expect(result.current.toasts).toHaveLength(2);
    act(() => {
      result.current.hold(false);
      vi.advanceTimersByTime(4999);
    });
    expect(result.current.toasts).toHaveLength(2);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.toasts).toHaveLength(0);
    vi.useRealTimers();
  });
});
