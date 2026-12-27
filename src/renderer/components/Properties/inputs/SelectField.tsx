import { useId } from "react";

interface Option<V extends string> {
  value: V;
  label: string;
  /** Optional per-option native tooltip. */
  title?: string;
}
interface Props<V extends string> {
  label: string;
  /**
   * Null for several objects that differ. One that isn't among the options is
   * shown as it is.
   */
  value: V | null;
  options: ReadonlyArray<Option<V>>;
  onChange: (v: V) => void;
  disabled?: boolean;
  "data-testid"?: string;
}

export function SelectField<V extends string>({
  label,
  value,
  options,
  onChange,
  ...rest
}: Props<V>): JSX.Element {
  const id = useId();
  const isListed = options.some((o) => o.value === value);
  return (
    <label htmlFor={id} className="field">
      <span className="field-label">{label}</span>
      <select
        id={id}
        aria-label={label}
        className="input"
        {...rest}
        value={value ?? ""}
        onChange={(e) => onChange(e.currentTarget.value as V)}
      >
        {!isListed && (
          <option value={value ?? ""} disabled>
            {value ?? "Mixed"}
          </option>
        )}
        {options.map((o) => (
          <option key={o.value} value={o.value} title={o.title}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
