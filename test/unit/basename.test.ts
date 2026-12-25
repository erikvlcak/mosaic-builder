import { describe, expect, it } from "vitest";
import { basename } from "../../src/renderer/basename";

describe("basename", () => {
  it.each([
    // On macOS and Linux a backslash is an ordinary character of a name.
    ["/pics/a\\b.png", "a\\b.png"],
    ["C:\\pics\\a.png", "a.png"],
    ["C:/pics/a.png", "a.png"],
    ["\\\\srv\\share\\a.png", "a.png"],
    ["a.png", "a.png"],
  ])("of %j is %j", (path, name) => {
    expect(basename(path)).toBe(name);
  });
});
