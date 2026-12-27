import {
  useId,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useEscape } from "../../hooks/useEscape";
import { useDocumentActive } from "../../tabs/DocumentActiveContext";

const CONTROLS = "button, input, select, textarea, [tabindex='0']";

interface Props {
  title: string;
  /** Names the test ids of the window and of its backdrop. */
  name: string;
  className?: string;
  style?: CSSProperties;
  /** Esc, or a press beside the window. */
  onClose: () => void;
  /** Enter, except on a button: that one is pressed. */
  onSubmit?: () => void;
  children: ReactNode;
}

/** A window over the app. It has the keyboard until it closes. */
export function Dialog({
  title,
  name,
  className = "",
  style,
  onClose,
  onSubmit,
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

  useEscape(true, onClose);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>): void {
    if (e.key === "Enter" && onSubmit !== undefined) {
      if (e.target instanceof HTMLButtonElement) return;
      e.preventDefault();
      // The figure has its keys back before this one is done, and would take it.
      e.stopPropagation();
      onSubmit();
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
        style={style}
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
