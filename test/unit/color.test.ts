import { describe, expect, it } from "vitest";
import { groundFor } from "../../src/renderer/model/color";

describe("groundFor", () => {
  // At least 3 : 1 (WCAG 2.1, 1.4.11), and the theme's own ground where both do.
  it.each([
    ["#000000", "light"],
    ["#1E232B", "light"],
    ["#FFFFFF", "dark"],
    ["#ffff00", "dark"],
    // Dark by the weights that a halo goes by, but 2.2 : 1 on white.
    ["#00C800", "dark"],
    ["#FF0000", "either"],
    ["#808080", "either"],
    ["no color", "either"],
  ])("%s is seen on: %s", (color, ground) => {
    expect(groundFor(color)).toBe(ground);
  });
});
