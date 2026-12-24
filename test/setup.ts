import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

// jsdom has no layout, so it has no ResizeObserver either.
globalThis.ResizeObserver ??= class {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
};

afterEach(() => cleanup());
