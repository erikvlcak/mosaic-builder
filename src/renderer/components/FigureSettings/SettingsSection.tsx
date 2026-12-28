import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import type {
  FigureSettingsView,
  SettingsSectionId,
} from "../../hooks/useFigureSettings";
import { useDocumentActive } from "../../tabs/DocumentActiveContext";

interface Props {
  id: SettingsSectionId;
  title: string;
  view: FigureSettingsView;
  /** What elements set themselves: the sentence about it, and its reset. */
  own?: { note: string; onReset: () => void } | null;
  children: ReactNode;
}

export function SettingsSection({
  id,
  title,
  view: { unfolded, toggle, toShow, onShown },
  own = null,
  children,
}: Props): JSX.Element {
  const sectionRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLButtonElement>(null);
  const contentId = useId();
  const isUnfolded = unfolded.has(id);
  const isInFront = useDocumentActive();

  useLayoutEffect(() => {
    if (!isInFront || toShow !== id) return;
    sectionRef.current?.scrollIntoView({ block: "nearest" });
    onShown();
  }, [isInFront, toShow, id, onShown]);

  return (
    <section ref={sectionRef} className="settings-section">
      <h3>
        <button
          ref={titleRef}
          type="button"
          className="settings-section-title"
          aria-expanded={isUnfolded}
          aria-controls={isUnfolded ? contentId : undefined}
          onClick={() => toggle(id)}
        >
          <svg
            className="settings-section-arrow"
            viewBox="0 0 16 16"
            aria-hidden="true"
          >
            <path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" />
          </svg>
          {title}
        </button>
      </h3>
      {isUnfolded && (
        <div
          id={contentId}
          className="settings-fields"
          role="group"
          aria-label={title}
        >
          {own !== null && (
            <div className="settings-own">
              <span>{own.note}</span>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  own.onReset();
                  // The button goes, and would take the keyboard with it.
                  titleRef.current?.focus();
                }}
              >
                Reset all
              </button>
            </div>
          )}
          {children}
        </div>
      )}
    </section>
  );
}
