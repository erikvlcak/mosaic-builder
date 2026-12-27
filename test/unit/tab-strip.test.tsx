// @vitest-environment jsdom
import { useState } from "react";
import { describe, it, expect, onTestFinished, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { TabStrip } from "../../src/renderer/components/Tabs/TabStrip";
import { useFocusOrigin } from "../../src/renderer/interaction/key-owner";
import { figureId, tabId } from "../../src/renderer/tabs/tab-model";

const TABS = [
  { id: "a", title: "cells.mosaic", path: "/figs/cells.mosaic", dirty: true },
  { id: "b", title: "Untitled 2", path: null, dirty: false },
];

describe("TabStrip", () => {
  it("shows each tab's name, marks the active and unsaved ones, and puts the full path on hover (B11)", () => {
    render(
      <TabStrip
        tabs={TABS}
        activeId="b"
        onSelect={vi.fn()}
        onClose={vi.fn()}
        onNew={vi.fn()}
      />,
    );
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual([
      "cells.mosaic•",
      "Untitled 2",
    ]);
    expect(tabs[1]!.getAttribute("aria-selected")).toBe("true");
    expect(screen.getAllByLabelText("Unsaved changes")).toHaveLength(1);
    expect(tabs[0]!.parentElement!.getAttribute("title")).toBe(
      "/figs/cells.mosaic",
    );
  });

  it("names the keys only at the active tab, which they close", () => {
    render(
      <TabStrip
        tabs={TABS}
        activeId="b"
        onSelect={vi.fn()}
        onClose={vi.fn()}
        onNew={vi.fn()}
      />,
    );
    const titleOf = (name: string) =>
      screen.getByRole("button", { name: `Close ${name}` }).title;
    expect(titleOf("cells.mosaic")).toBe("Close tab");
    expect(titleOf("Untitled 2")).toMatch(/^Close tab \(.+W\)$/);
  });

  it("selects, closes and adds tabs through its callbacks (B11, B13)", () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    const onNew = vi.fn();
    render(
      <TabStrip
        tabs={TABS}
        activeId="b"
        onSelect={onSelect}
        onClose={onClose}
        onNew={onNew}
      />,
    );
    fireEvent.click(screen.getByRole("tab", { name: /cells\.mosaic/ }));
    expect(onSelect).toHaveBeenCalledWith("a");
    fireEvent.click(screen.getByRole("button", { name: "Close Untitled 2" }));
    expect(onClose).toHaveBeenCalledWith("b");
    fireEvent.click(screen.getByRole("button", { name: "New tab" }));
    expect(onNew).toHaveBeenCalledTimes(1);
  });

  it("is a list of tabs only, each of which names its figure", () => {
    render(
      <TabStrip
        tabs={TABS}
        activeId="b"
        onSelect={vi.fn()}
        onClose={vi.fn()}
        onNew={vi.fn()}
      />,
    );
    const tabs = screen.getAllByRole("tab");
    const list = screen.getByRole("tablist", { name: "Open figures" });
    expect(list.childElementCount).toBe(0);
    expect(list.getAttribute("aria-owns")).toBe(
      tabs.map((tab) => tab.id).join(" "),
    );
    expect(tabs.map((tab) => tab.getAttribute("aria-controls"))).toEqual([
      figureId("a"),
      figureId("b"),
    ]);
    expect(tabs.map((tab) => tab.id)).toEqual([tabId("a"), tabId("b")]);
  });

  function Strip({ onMenu }: { onMenu?: (id: string) => void }) {
    const [activeId, setActiveId] = useState("a");
    useFocusOrigin();
    return (
      <TabStrip
        tabs={[...TABS, { id: "c", title: "c", path: null, dirty: false }]}
        activeId={activeId}
        onSelect={setActiveId}
        onClose={vi.fn()}
        onNew={vi.fn()}
        onTabContextMenu={(id) => onMenu?.(id)}
      />
    );
  }
  const active = () => screen.getByRole("tab", { selected: true });
  const press = (key: string, more = {}) =>
    fireEvent.keyDown(document.activeElement!, { key, ...more });
  function tabToStrip() {
    press("Tab");
    act(() => active().focus());
  }

  it("is one stop of the Tab key, and the arrow keys go to the next tab", () => {
    render(<Strip />);
    expect(screen.getAllByRole("tab").map((t) => t.tabIndex)).toEqual([
      0, -1, -1,
    ]);
    for (const close of screen.getAllByRole("button", { name: /^Close/ })) {
      expect(close.tabIndex).toBe(-1);
    }
    tabToStrip();
    const steps = [
      ["ArrowRight", "b"],
      ["End", "c"],
      ["ArrowRight", "a"],
      ["ArrowLeft", "c"],
      ["Home", "a"],
    ];
    for (const [key, id] of steps) {
      press(key!);
      expect([key, active().id]).toEqual([key, tabId(id!)]);
      expect(document.activeElement).toBe(active());
    }
  });

  it("leaves the arrow keys to the figure after a click on a tab", () => {
    render(<Strip />);
    fireEvent.pointerDown(active());
    act(() => active().focus());
    expect(press("ArrowRight")).toBe(true);
    expect(active().id).toBe(tabId("a"));
  });

  it.each([
    ["Shift+F10", { key: "F10", shiftKey: true }],
    ["the Menu key", { key: "ContextMenu" }],
  ])("opens the menu of the focused tab with %s", (_name, key) => {
    const onMenu = vi.fn();
    const onWindowKey = vi.fn();
    window.addEventListener("keydown", onWindowKey);
    render(<Strip onMenu={onMenu} />);
    tabToStrip();
    onWindowKey.mockClear();
    fireEvent.keyDown(document.activeElement!, key);
    window.removeEventListener("keydown", onWindowKey);
    expect(onMenu).toHaveBeenCalledWith("a");
    // Or the menu of what is selected in the figure opens as well.
    expect(onWindowKey).not.toHaveBeenCalled();
  });

  it("brings the active tab into view, with its ×", () => {
    const seen: Element[] = [];
    HTMLElement.prototype.scrollIntoView = function () {
      seen.push(this);
    };
    onTestFinished(() => {
      delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
    });
    render(<Strip />);
    fireEvent.click(screen.getByRole("tab", { name: "c" }));
    expect(seen.at(-1)?.contains(active())).toBe(true);
    expect(seen.at(-1)?.contains(screen.getByLabelText("Close c"))).toBe(true);
  });
});
