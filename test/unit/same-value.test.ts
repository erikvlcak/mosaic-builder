import { describe, expect, it } from "vitest";
import { sameValue } from "../../src/renderer/model/same-value";

describe("sameValue", () => {
  it.each<[string, unknown, unknown]>([
    ["equal nested data", { a: [1, { b: "x" }] }, { a: [1, { b: "x" }] }],
    ["keys in another order", { a: 1, b: 2 }, { b: 2, a: 1 }],
    ["an undefined field and an absent one", { a: 1, b: undefined }, { a: 1 }],
    ["numbers that differ in their last digits", { x: 0.1 + 0.2 }, { x: 0.3 }],
    ["NaN and NaN", NaN, NaN],
    ["0 and -0", 0, -0],
    ["null and null", { a: null }, { a: null }],
  ])("is true for %s", (_name, a, b) => {
    expect(sameValue(a, b)).toBe(true);
    expect(sameValue(b, a)).toBe(true);
  });

  it.each<[string, unknown, unknown]>([
    ["a different value deep inside", { a: [{ b: 1 }] }, { a: [{ b: 2 }] }],
    ["a small but real difference", 0.5, 0.500001],
    ["a field only one of them has", { a: 1, b: 2 }, { a: 1 }],
    ["a longer array", [1, 2], [1]],
    ["another order in an array", [1, 2], [2, 1]],
    ["an empty array and an empty object", [], {}],
    ["null and an absent field", { a: null }, {}],
    ["null and an empty object", null, {}],
    ["a number and its text", 1, "1"],
    ["0 and false", 0, false],
    ["NaN and a number", NaN, 0],
  ])("is false for %s", (_name, a, b) => {
    expect(sameValue(a, b)).toBe(false);
    expect(sameValue(b, a)).toBe(false);
  });
});
