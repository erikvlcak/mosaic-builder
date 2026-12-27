import { GLYPHS } from "../../platform/shortcuts";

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
  return (
    <div className="tab-strip" role="tablist" aria-label="Open figures">
      {tabs.map((t) => {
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
              type="button"
              role="tab"
              className="tab-label"
              aria-selected={active}
              onClick={() => onSelect(t.id)}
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
