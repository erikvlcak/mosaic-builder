import { useId } from "react";
import { useDraft } from "./useDraft";

interface Props {
  label: string;
  /** "#RRGGBB" or "#RRGGBBAA", or null for several objects that differ. */
  value: string | null;
  onChange: (hex: string) => void;
  onBlur?: () => void;
  allowAlpha?: boolean;
}

const HEX6 = /^#[0-9A-Fa-f]{6}$/;
const HEX8 = /^#[0-9A-Fa-f]{8}$/;

/**
 * Canonical "no fill" value. Callers that store an optional color compare
 * against this to drop the field instead of persisting a zero-alpha fill.
 */
export const TRANSPARENT_HEX = "#FFFFFF00";

function isValidHex(s: string, allowAlpha: boolean): boolean {
  return HEX6.test(s) || (allowAlpha && HEX8.test(s));
}

export function isTransparentHex(s: string): boolean {
  return HEX8.test(s) && s.slice(7).toLowerCase() === "00";
}

/**
 * Native color picker swatch + hex text input. The text input ONLY emits
 * `onChange` when the value is a complete valid `#RRGGBB` (or `#RRGGBBAA`
 * if `allowAlpha`). Anything else stays in the field while it is typed, and
 * leaving the field brings the last valid color back.
 */
export function ColorField({
  label,
  value,
  onChange,
  onBlur,
  allowAlpha = false,
}: Props): JSX.Element {
  const id = useId();
  return (
    <label htmlFor={id} className="field">
      <span className="field-label">{label}</span>
      <ColorInputs
        id={id}
        label={label}
        value={value}
        onChange={onChange}
        onBlur={onBlur}
        allowAlpha={allowAlpha}
      />
    </label>
  );
}

interface InputsProps extends Omit<Props, "onBlur"> {
  id?: string;
  onBlur?: (() => void) | undefined;
}

/**
 * The swatch + hex row without a label, for hosts that render their own
 * label row. With `allowAlpha`, a "None" toggle makes transparency reachable
 * without typing an 8-digit hex: the native picker can only produce opaque
 * colors, so it would otherwise be a dead end.
 */
export function ColorInputs({
  id,
  label,
  value,
  onChange,
  onBlur,
  allowAlpha = false,
}: InputsProps): JSX.Element {
  // The native picker only emits 6-digit hex; the text input handles 8-digit if allowed.
  const swatch =
    value !== null && value.length >= 7 ? value.slice(0, 7) : "#000000";
  const transparent = allowAlpha && value !== null && isTransparentHex(value);
  let swatchClass = "input-color";
  if (value === null) swatchClass += " is-mixed";
  else if (transparent) swatchClass += " is-transparent";
  const [typed, setTyped] = useDraft(value);
  return (
    <span style={{ display: "flex", gap: 6 }}>
      <input
        id={id}
        aria-label={label}
        type="color"
        className={swatchClass}
        value={swatch}
        onChange={(e) => onChange(e.currentTarget.value)}
        onBlur={onBlur}
      />
      <input
        type="text"
        aria-label={`${label} hex`}
        className="input"
        value={typed ?? value ?? ""}
        placeholder={value === null ? "Mixed" : undefined}
        spellCheck={false}
        onChange={(e) => {
          const raw = e.currentTarget.value;
          setTyped(raw);
          if (isValidHex(raw, allowAlpha)) onChange(raw);
        }}
        onBlur={() => {
          setTyped(null);
          onBlur?.();
        }}
        style={{ flex: 1, minWidth: 0, fontVariantNumeric: "tabular-nums" }}
      />
      {allowAlpha && (
        <button
          type="button"
          className="btn"
          aria-label={`${label} transparent`}
          aria-pressed={transparent}
          title="Transparent (no fill)"
          onClick={() => onChange(transparent ? swatch : TRANSPARENT_HEX)}
          onBlur={onBlur}
        >
          None
        </button>
      )}
    </span>
  );
}
