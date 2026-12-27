import { useEffect, useRef, type KeyboardEvent } from "react";
import { isFocusFromKeys } from "../../interaction/key-owner";
import { GLYPHS } from "../../platform/shortcuts";
import { figureId, tabId } from "../../tabs/tab-model";
import { isMenuKey } from "../ContextMenu/menu-keys";

export interface TabStripItem {
  id: string;
  title: string;
  /** Full path for the hover tooltip; null for an untitled tab. */
  path: string | null;
  dirty: boolean;
}

interface Props {
  tabs: readonly TabStripItem[];
  activeId: string;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onNew: () => void;
  /** A right-click on a tab, in window coordinates. */
  onTabContextMenu?: (id: string, x: number, y: number) => void;
}

/** The document tab strip below the top bar (design D12). */
export function TabStrip({
  tabs,
  activeId,
  onSelect,
  onClose,
  onNew,
  onTabContextMenu,
}: Props): JSX.Element {
  const labelsRef = useRef(new Map<string, HTMLButtonElement>());

  useEffect(() => {
    // jsdom has none.
    labelsRef.current
      .get(activeId)
      ?.closest(".tab")
      ?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [activeId, tabs.length]);

  function onKeyDown(e: KeyboardEvent, at: number): void {
    // After a click on a tab the user goes on with the figure.
    if (!isFocusFromKeys()) return;
    if (isMenuKey(e)) {
      const box = e.currentTarget.getBoundingClientRect();
      e.preventDefault();
      // Or the menu of what is selected in the figure opens as well.
      e.stopPropagation();
      onTabContextMenu?.(tabs[at]!.id, box.left + 8, box.bottom);
      return;
    }
    if (e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;
    const to = {
      ArrowLeft: (at - 1 + tabs.length) % tabs.length,
      ArrowRight: (at + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    const { id } = tabs[to]!;
    onSelect(id);
    labelsRef.current.get(id)?.focus();
  }

  return (
    <div className="tab-strip">
      {/* A list of tabs may hold nothing else, and beside each is its ×. */}
      <div
        role="tablist"
        aria-label="Open figures"
        aria-owns={tabs.map((t) => tabId(t.id)).join(" ")}
      />
      <div className="tab-scroller">
        {tabs.map((t, i) => {
          const active = t.id === activeId;
          return (
            <div
              key={t.id}
              className={active ? "tab is-active" : "tab"}
              title={t.path ?? t.title}
              onContextMenu={(e) => {
                e.preventDefault();
                onTabContextMenu?.(t.id, e.clientX, e.clientY);
              }}
            >
              <button
                ref={(el) => {
                  if (el === null) labelsRef.current.delete(t.id);
                  else labelsRef.current.set(t.id, el);
                }}
                type="button"
                role="tab"
                id={tabId(t.id)}
                className="tab-label"
                aria-selected={active}
                aria-controls={figureId(t.id)}
                tabIndex={active ? 0 : -1}
                onClick={() => onSelect(t.id)}
                onKeyDown={(e) => onKeyDown(e, i)}
              >
                <span className="tab-title">{t.title}</span>
                {t.dirty && (
                  <span className="tab-dirty" aria-label="Unsaved changes">
                    •
                  </span>
                )}
              </button>
              <button
                type="button"
                className="tab-close"
                // The keyboard has the tab's menu and the shortcut.
                tabIndex={-1}
                aria-label={`Close ${t.title}`}
                // The keys close the active tab, whichever one is pointed at.
                title={
                  active
                    ? `Close tab (${GLYPHS.chord(GLYPHS.mod, "W")})`
                    : "Close tab"
                }
                onClick={() => onClose(t.id)}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        className="tab-new"
        aria-label="New tab"
        title={`New figure (${GLYPHS.chord(GLYPHS.mod, "N")})`}
        onClick={onNew}
      >
        +
      </button>
    </div>
  );
}
