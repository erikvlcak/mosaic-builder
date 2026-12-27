import { describe, it, expect } from "vitest";
import {
  activeAfterClose,
  neighbourTabId,
  nextUntitledN,
  resolveOpenTarget,
  resolveTabShortcut,
  tabTitle,
  type TabInfo,
  type TabKey,
} from "../../src/renderer/tabs/tab-model";

function tab(id: string, over: Partial<TabInfo> = {}): TabInfo {
  return {
    id,
    untitledN: 1,
    path: null,
    dirty: false,
    untouched: false,
    canUndo: false,
    canRedo: false,
    ...over,
  };
}

describe("tabTitle", () => {
  it("names untitled tabs Untitled, Untitled 2, … and saved tabs by basename (B11)", () => {
    expect(tabTitle({ untitledN: 1, path: null })).toBe("Untitled");
    expect(tabTitle({ untitledN: 2, path: null })).toBe("Untitled 2");
    expect(tabTitle({ untitledN: 2, path: "/figs/cells.mosaic" })).toBe(
      "cells.mosaic",
    );
  });
});

describe("nextUntitledN", () => {
  it("takes the lowest number no open untitled tab uses (B11, B13)", () => {
    expect(nextUntitledN([])).toBe(1);
    expect(nextUntitledN([tab("a")])).toBe(2);
    expect(
      nextUntitledN([tab("a", { untitledN: 1 }), tab("b", { untitledN: 3 })]),
    ).toBe(2);
    // A saved tab no longer shows its number, so it frees it.
    expect(nextUntitledN([tab("a", { path: "/x.mosaic" })])).toBe(1);
  });
});

describe("neighbourTabId", () => {
  it("cycles forward and back, wrapping at both ends (B16)", () => {
    const ids = ["a", "b", "c"];
    expect(neighbourTabId(ids, "a", 1)).toBe("b");
    expect(neighbourTabId(ids, "c", 1)).toBe("a");
    expect(neighbourTabId(ids, "a", -1)).toBe("c");
    expect(neighbourTabId(["a"], "a", 1)).toBe("a");
  });
});

describe("activeAfterClose", () => {
  it("keeps the active tab when a background tab closes, else takes a neighbour (B13)", () => {
    const ids = ["a", "b", "c"];
    expect(activeAfterClose(ids, "a", "b")).toBe("b");
    expect(activeAfterClose(ids, "b", "b")).toBe("c");
    expect(activeAfterClose(ids, "c", "c")).toBe("b");
    expect(activeAfterClose(["a"], "a", "a")).toBeNull();
  });
});

describe("resolveOpenTarget", () => {
  it("switches to a tab that already has the path (B12)", () => {
    const tabs = [tab("a", { path: "/x.mosaic" }), tab("b")];
    expect(resolveOpenTarget(tabs, "b", "/x.mosaic")).toEqual({
      kind: "switch",
      tabId: "a",
    });
  });

  it.each([
    ["C:\\Figs\\x.mosaic", "c:/figs/X.mosaic"],
    ["/\u00e9.mosaic", "/e\u0301.mosaic"],
  ])("switches to the tab with %j for %j, the same file", (open, path) => {
    const tabs = [tab("a", { path: open }), tab("b")];
    expect(resolveOpenTarget(tabs, "b", path)).toEqual({
      kind: "switch",
      tabId: "a",
    });
  });

  it("loads into an untouched active tab, else opens a new one (B12)", () => {
    expect(
      resolveOpenTarget([tab("a", { untouched: true })], "a", "/y.mosaic"),
    ).toEqual({ kind: "into-active" });
    expect(resolveOpenTarget([tab("a")], "a", "/y.mosaic")).toEqual({
      kind: "new-tab",
    });
  });
});

describe("resolveTabShortcut", () => {
  const none: TabKey = {
    key: "",
    code: "",
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
  };
  const cases: Array<
    [string, Partial<TabKey>, boolean, "next" | "prev" | null]
  > = [
    ["Ctrl+Tab", { key: "Tab", ctrlKey: true }, false, "next"],
    [
      "Ctrl+Shift+Tab",
      { key: "Tab", ctrlKey: true, shiftKey: true },
      false,
      "prev",
    ],
    ["Ctrl+Tab on mac", { key: "Tab", ctrlKey: true }, true, "next"],
    [
      "⌘⇧]",
      { key: "}", code: "BracketRight", metaKey: true, shiftKey: true },
      true,
      "next",
    ],
    [
      "⌘⇧[",
      { key: "{", code: "BracketLeft", metaKey: true, shiftKey: true },
      true,
      "prev",
    ],
    [
      "⌘⇧] off mac",
      { code: "BracketRight", metaKey: true, shiftKey: true },
      false,
      null,
    ],
    ["plain Tab", { key: "Tab" }, false, null],
    ["Ctrl+Alt+Tab", { key: "Tab", ctrlKey: true, altKey: true }, false, null],
  ];
  it.each(cases)("%s (B16)", (_name, over, isMac, expected) => {
    expect(resolveTabShortcut({ ...none, ...over }, isMac)).toBe(expected);
  });
});
