// @vitest-environment jsdom
import { expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useDraft } from "../../src/renderer/components/Properties/inputs/useDraft";

it("keeps the text through the answer to it, whatever that is", () => {
  const { result, rerender } = renderHook(useDraft<number>, {
    initialProps: 12,
  });
  expect(result.current[0]).toBeNull();
  act(() => {
    result.current[1]("1");
    rerender(4);
  });
  expect(result.current[0]).toBe("1");
  rerender(4);
  expect(result.current[0]).toBe("1");
  act(() => result.current[1](null));
  expect(result.current[0]).toBeNull();
});

it("forgets the text for good when the value changes from outside", () => {
  const { result, rerender } = renderHook(useDraft<number>, {
    initialProps: 2,
  });
  act(() => result.current[1]("5"));
  expect(result.current[0]).toBe("5");
  rerender(3);
  expect(result.current[0]).toBeNull();
  rerender(2);
  expect(result.current[0]).toBeNull();
});
