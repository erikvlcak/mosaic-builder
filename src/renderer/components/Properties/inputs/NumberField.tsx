import { useId, type ChangeEvent } from "react";
import { useDraft } from "./useDraft";

interface Props {
  label: string;
  /** Null while there is none, which `placeholder` then explains. */
  value: number | null;
  placeholder?: string;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  "data-testid"?: string;
  onChange: (n: number) => void;
  /** The field was emptied. Without it, the old value comes back on blur. */
  onClear?: () => void;
  onBlur?: () => void;
}

/**
 * The `min` for a number input. The browser counts its steps from there: with
 * 0.001, one down from 100 would be 99.001. A minimum that isn't on a step is
 * for the caller alone to keep.
 */
function minAttribute(min: number | undefined, step: number): { min?: number } {
  return min !== undefined && min % step === 0 ? { min } : {};
}

/** Whether the arrows of a number input made the change: a plain Event. */
export function isSpinnerStep(e: ChangeEvent<HTMLInputElement>): boolean {
  return !(e.nativeEvent instanceof InputEvent);
}

export function NumberField({
  unit,
  ...props
}: Props & { unit?: string }): JSX.Element {
  const id = useId();
  const input = <NumberInput id={id} {...props} />;
  return (
    <label htmlFor={id} className="field">
      <span className="field-label">{props.label}</span>
      {unit === undefined ? (
        input
      ) : (
        <span className="field-with-unit">
          {input} {unit}
        </span>
      )}
    </label>
  );
}

interface InputProps extends Omit<Props, "onBlur"> {
  id?: string;
  onBlur?: (() => void) | undefined;
  className?: string;
  title?: string;
  /** Gray like `disabled`, but it keeps the focus that it has. */
  isGray?: boolean;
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
  onClear,
  onBlur,
  placeholder,
  className = "input",
  title,
  isGray = false,
  ...rest
}: InputProps): JSX.Element {
  const testId = rest["data-testid"];
  // With a minimum of 0.001, the 0 of "0.5" would otherwise turn into 0.001
  // under the caret.
  const [typed, setTyped] = useDraft(value);
  return (
    <input
      id={id}
      aria-label={label}
      type="number"
      className={className}
      title={title}
      value={typed ?? value ?? ""}
      placeholder={placeholder}
      step={step}
      {...(isGray ? { readOnly: true, "aria-disabled": true } : {})}
      // EOPT (exactOptionalPropertyTypes) requires conditional spread for optional DOM attrs;
      // passing min={undefined} is a type error even though the DOM accepts it.
      {...minAttribute(min, step)}
      {...(max !== undefined ? { max } : {})}
      {...(disabled !== undefined ? { disabled } : {})}
      {...(testId !== undefined ? { "data-testid": testId } : {})}
      onChange={(e) => {
        const raw = e.currentTarget.value;
        if (raw === "") {
          setTyped(raw);
          onClear?.();
          return;
        }
        const n = Number(raw);
        if (!Number.isFinite(n)) return;
        // The browser stops at a `min` it knows.
        if (isSpinnerStep(e) && min !== undefined && n < min) return;
        let clamped = n;
        if (min !== undefined && clamped < min) clamped = min;
        if (max !== undefined && clamped > max) clamped = max;
        setTyped(raw);
        onChange(clamped);
      }}
      onBlur={() => {
        setTyped(null);
        onBlur?.();
      }}
    />
  );
}
