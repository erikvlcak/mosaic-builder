import {
  useId,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useDocumentActive } from "../../tabs/DocumentActiveContext";

const CONTROLS = "button, input, select, textarea, [tabindex='0']";

interface Props {
  title: string;
  /** Names the test ids of the window and of its backdrop. */
  name: string;
  className?: string;
  /** Esc, or a press beside the window. */
  onClose: () => void;
  children: ReactNode;
}

/** A window over the app. It has the keyboard until it closes. */
export function Dialog({
  title,
  name,
  className = "",
  onClose,
  children,
}: Props): JSX.Element {
  const ref = useRef<HTMLDivElement | null>(null);
  const titleId = useId();
  const documentActive = useDocumentActive();

  useLayoutEffect(() => {
    const before = document.activeElement;
    const el = ref.current;
    return () => {
      const hasFocus = el?.contains(document.activeElement) === true;
      if (hasFocus && before instanceof HTMLElement) before.focus();
    };
  }, []);

  // Also when its tab comes back to the front.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!documentActive || el === null) return;
    if (!el.contains(document.activeElement)) el.focus();
  }, [documentActive]);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>): void {
    if (e.key === "Escape") {
      e.preventDefault();
      // One level per press: the figure behind would clear its selection.
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== "Tab") return;
    const controls = Array.from(
      e.currentTarget.querySelectorAll<HTMLElement>(CONTROLS),
    ).filter((el) => !el.matches(":disabled"));
    const [first, last] = [controls[0], controls.at(-1)];
    const { activeElement } = document;
    const isAtEnd = e.shiftKey
      ? activeElement === first || activeElement === e.currentTarget
      : activeElement === last;
    if (!isAtEnd) return;
    e.preventDefault();
    (e.shiftKey ? last : first)?.focus();
  }

  return (
    <div
      data-testid={`${name}-backdrop`}
      className="dialog-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid={`${name}-modal`}
        className={`dialog ${className}`}
        onKeyDown={onKeyDown}
      >
        <h2 id={titleId} className="dialog-title">
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
}
