import { useEffect, useRef } from "react";
import type { Toast, ToastKind } from "../../hooks/useToasts";

interface Props {
  toasts: ReadonlyArray<Toast>;
  onDismiss: (id: string) => void;
  /** Whether someone is reading, so that no message may go. */
  onHold: (on: boolean) => void;
}

const ICONS: Record<ToastKind, string> = {
  error: "!",
  warning: "!",
  info: "i",
  success: "✓",
};

const A11Y_ROLE: Record<ToastKind, "alert" | "status"> = {
  error: "alert",
  warning: "alert",
  info: "status",
  success: "status",
};

export function ToastTray({ toasts, onDismiss, onHold }: Props): JSX.Element {
  const trayRef = useRef<HTMLDivElement>(null);
  // Those that stay can be more than the window has room for.
  useEffect(() => {
    const tray = trayRef.current;
    if (tray !== null) tray.scrollTop = tray.scrollHeight;
  }, [toasts.length]);

  return (
    <div
      ref={trayRef}
      className="toast-tray"
      aria-live="polite"
      aria-atomic="false"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          role={A11Y_ROLE[t.kind]}
          className={`toast toast--${t.kind}`}
          onPointerEnter={() => onHold(true)}
          onPointerLeave={() => onHold(false)}
          onFocus={() => onHold(true)}
          onBlur={() => onHold(false)}
        >
          <span
            aria-hidden="true"
            style={{
              flex: "0 0 auto",
              width: 18,
              height: 18,
              borderRadius: "50%",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 11,
              fontWeight: 700,
              fontFamily: "Georgia, serif",
              background: "currentColor",
              marginTop: 1,
            }}
          >
            <span style={{ color: "var(--c-surface)" }}>{ICONS[t.kind]}</span>
          </span>
          <span className="toast-message">{t.message}</span>
          <button
            type="button"
            aria-label="Dismiss notification"
            className="toast-dismiss"
            onClick={() => {
              // It goes from under the pointer, which then never leaves it.
              onHold(false);
              onDismiss(t.id);
            }}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
