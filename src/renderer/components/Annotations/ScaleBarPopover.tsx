import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type { BarLength } from "../../model/annotations";
import { useDocumentActive } from "../../tabs/DocumentActiveContext";
import type { LengthUnits } from "../Properties/ScalebarAnnoForm";

const MARGIN_PX = 8;

interface Props {
  /** The clicked point, in CSS px of the annotation layer. */
  x: number;
  y: number;
  offered: {
    lengthValue: number | null;
    lengthUnit: BarLength["lengthUnit"];
  };
  units: LengthUnits;
  onAdd: (length: BarLength) => void;
  onCancel: () => void;
}

/** The Scale tool's window: the length of the bar that the click asked for. */
export function ScaleBarPopover({
  x,
  y,
  offered,
  units,
  onAdd,
  onCancel,
}: Props): JSX.Element {
  const formRef = useRef<HTMLFormElement | null>(null);
  const lengthRef = useRef<HTMLInputElement | null>(null);
  const [place, setPlace] = useState({ left: x, top: y });
  const [length, setLength] = useState(String(offered.lengthValue ?? ""));
  const [unit, setUnit] = useState(offered.lengthUnit);
  const [error, setError] = useState<string | null>(null);
  const documentActive = useDocumentActive();

  useLayoutEffect(() => {
    const form = formRef.current;
    const pane = form?.closest(".canvas-pane");
    if (form && pane) {
      const box = form.getBoundingClientRect();
      const { left, top } = pane.getBoundingClientRect();
      // Without the pane's scroll bars.
      const right = left + pane.clientWidth;
      const bottom = top + pane.clientHeight;
      setPlace((now) => ({
        left: now.left + shift(box.left, box.width, left, right),
        top: now.top + shift(box.top, box.height, top, bottom),
      }));
    }
    // The error makes the window taller.
  }, [error]);

  // One frame later: the window opens on `pointerdown`, and the `mousedown`
  // that follows takes the focus away again.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      lengthRef.current?.focus({ preventScroll: true });
      lengthRef.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  // Before the global handlers: one level per press of Esc.
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;
  useEffect(() => {
    if (!documentActive) return;
    function onKeyDown(e: KeyboardEvent): void {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onCancelRef.current();
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [documentActive]);

  function submit(e: FormEvent): void {
    e.preventDefault();
    const lengthValue = parseFloat(length);
    if (!Number.isFinite(lengthValue) || lengthValue <= 0) {
      setError("Length must be a positive number.");
      return;
    }
    onAdd({ lengthValue, lengthUnit: unit });
  }

  return (
    <form
      ref={formRef}
      role="dialog"
      aria-label="New scale bar"
      className="scalebar-popover"
      data-testid="anno-scalebar-popover"
      data-interactive="true"
      // The browser's own message would hide ours.
      noValidate
      onSubmit={submit}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      style={place}
    >
      <input
        ref={lengthRef}
        type="number"
        className="input input-num"
        aria-label="Length"
        min={0}
        step="any"
        value={length}
        onChange={(e) => {
          setLength(e.target.value);
          setError(null);
        }}
        data-testid="anno-scalebar-length"
      />
      <select
        className="input"
        aria-label="Unit"
        value={unit}
        onChange={(e) => setUnit(e.target.value as BarLength["lengthUnit"])}
        data-testid="anno-scalebar-unit"
      >
        {units.map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <button
        type="submit"
        className="btn btn-primary"
        data-testid="anno-scalebar-add"
      >
        Add
      </button>
      <button
        type="button"
        className="btn"
        onClick={onCancel}
        data-testid="anno-scalebar-cancel"
      >
        Cancel
      </button>
      {error !== null && (
        <p role="alert" className="scalebar-popover-error">
          {error}
        </p>
      )}
    </form>
  );
}

/** How far to move a box so that it lies between the edges, the first one first. */
function shift(at: number, size: number, from: number, to: number): number {
  const last = to - MARGIN_PX - size;
  return Math.max(from + MARGIN_PX, Math.min(at, last)) - at;
}
