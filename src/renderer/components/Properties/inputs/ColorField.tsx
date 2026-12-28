import { useId } from "react";
import { isTransparentHex, TRANSPARENT_HEX } from "../../../model/color";
import { useDraft } from "./useDraft";

interface Props {
  label: string;
  /** "#RRGGBB" or "#RRGGBBAA", or null for several objects that differ. */
  value: string | null;
  onChange: (hex: string) => void;
  /** Adds "None": the color picker of the system knows only opaque colors. */
  allowAlpha?: boolean;
  /**
   * The "None" button, which is complete at once. Without it, `onChange` hears
   * of that too.
   */
  onToggleNone?: (hex: string) => void;
}

/**
 * The color that is meant, as "#RRGGBB" or "#RRGGBBAA". Other programs copy it
 * without the "#", in the short form, or with a space.
 */
function hexOf(typed: string, allowAlpha: boolean): string | null {
  const digits = /^#?([0-9A-Fa-f]+)$/.exec(typed.trim())?.[1];
  if (digits === undefined) return null;
  if (digits.length === 3) return `#${digits.replace(/./g, "$&$&")}`;
  const isWhole = digits.length === 6 || (allowAlpha && digits.length === 8);
  return isWhole ? `#${digits}` : null;
}

/**
 * Native color picker swatch + hex text input. The text input ONLY emits
 * `onChange` when the text is a whole color (`hexOf`). Anything else stays in
 * the field while it is typed, and leaving the field brings the last whole
 * color back.
 */
export function ColorField({
  label,
  value,
  onChange,
  allowAlpha = false,
  onToggleNone = onChange,
}: Props): JSX.Element {
  const id = useId();
  // The native picker only emits 6-digit hex; the text input handles 8-digit if allowed.
  const swatch =
    value !== null && value.length >= 7 ? value.slice(0, 7) : "#000000";
  const transparent = allowAlpha && value !== null && isTransparentHex(value);
  let swatchClass = "input-color";
  if (value === null) swatchClass += " is-mixed";
  else if (transparent) swatchClass += " is-transparent";
  const [typed, setTyped] = useDraft(value);
  return (
    <label htmlFor={id} className="field">
      <span className="field-label">{label}</span>
      <span style={{ display: "flex", gap: 6 }}>
        <input
          id={id}
          aria-label={label}
          type="color"
          className={swatchClass}
          value={swatch}
          onChange={(e) => onChange(e.currentTarget.value)}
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
            const hex = hexOf(raw, allowAlpha);
            if (hex !== null) onChange(hex);
          }}
          onBlur={() => setTyped(null)}
          style={{ flex: 1, minWidth: 0, fontVariantNumeric: "tabular-nums" }}
        />
        {allowAlpha && (
          <button
            type="button"
            className="btn"
            aria-label={`${label} transparent`}
            aria-pressed={transparent}
            title="Transparent (no fill)"
            onClick={() => onToggleNone(transparent ? swatch : TRANSPARENT_HEX)}
          >
            None
          </button>
        )}
      </span>
    </label>
  );
}
