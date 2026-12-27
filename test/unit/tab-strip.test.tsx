// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TabStrip } from "../../src/renderer/components/Tabs/TabStrip";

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
});
