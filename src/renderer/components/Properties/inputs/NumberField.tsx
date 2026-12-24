import { useId, useState } from "react";

interface Props {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  "data-testid"?: string;
  onChange: (n: number) => void;
  onBlur?: () => void;
}

/**
 * The `min` for a number input. The browser counts its steps from there: with
 * 0.001, one down from 100 would be 99.001. A minimum that isn't on a step is
 * for the caller alone to keep.
 */
export function minAttribute(
  min: number | undefined,
  step: number,
): { min?: number } {
  return min !== undefined && min % step === 0 ? { min } : {};
}

export function NumberField(props: Props): JSX.Element {
  const id = useId();
  return (
    <label htmlFor={id} className="field">
      <span className="field-label">{props.label}</span>
      <NumberInput id={id} {...props} />
    </label>
  );
}

/** The input without a label, for hosts that render their own label row. */
export function NumberInput({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  disabled,
  onChange,
  onBlur,
  ...rest
}: Props & { id?: string }): JSX.Element {
  const testId = rest["data-testid"];
  // What is being typed, and the value it stands for. With a minimum of 0.001,
  // the 0 of "0.5" would otherwise turn into 0.001 under the caret. Any other
  // value came from outside, such as an Undo, and replaces it.
  const [draft, setDraft] = useState<{ raw: string; value: number } | null>(
    null,
  );
  return (
    <input
      id={id}
      aria-label={label}
      type="number"
      className="input"
      value={draft?.value === value ? draft.raw : value}
      step={step}
      // EOPT (exactOptionalPropertyTypes) requires conditional spread for optional DOM attrs;
      // passing min={undefined} is a type error even though the DOM accepts it.
      {...minAttribute(min, step)}
      {...(max !== undefined ? { max } : {})}
      {...(disabled !== undefined ? { disabled } : {})}
      {...(testId !== undefined ? { "data-testid": testId } : {})}
      onChange={(e) => {
        const raw = e.currentTarget.value;
        if (raw === "") {
          setDraft({ raw, value });
          return;
        }
        const n = Number(raw);
        if (!Number.isFinite(n)) return;
        // The browser stops at a `min` it knows. A step is a plain Event.
        const isStep = !(e.nativeEvent instanceof InputEvent);
        if (isStep && min !== undefined && n < min) return;
        let clamped = n;
        if (min !== undefined && clamped < min) clamped = min;
        if (max !== undefined && clamped > max) clamped = max;
        setDraft({ raw, value: clamped });
        onChange(clamped);
      }}
      onBlur={() => {
        setDraft(null);
        onBlur?.();
      }}
    />
  );
}
