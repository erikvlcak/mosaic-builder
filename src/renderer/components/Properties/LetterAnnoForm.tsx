/**
 * Properties form for a single derived letter (spec 08). Letters are not
 * stored on `state.annotations` — they're synthesised from the panel grid
 * + `letterOverrides[panelId]` by `figure-derivations`. This form mutates
 * the override map directly via `setLetterOverride`.
 *
 * UX contract:
 *  - The text input shows the current text override (or empty with the
 *    derived label as placeholder). Empty input clears the text override
 *    but preserves any style override (so a recolored letter doesn't lose
 *    its color when the user wipes the text).
 *  - Style fields are never disabled: editing one writes that field's
 *    override, starting from the global value for every other field. The
 *    paired "Use global" checkbox shows whether the field is overridden;
 *    ticking it drops the override, unticking it seeds the override with
 *    the current global value so the visible field doesn't jump.
 */

import type { Dispatch } from "react";
import type { LetterOverride } from "../../model/figure-state";
import type { LetterStyle } from "../../model/global-style";
import type { FigureAction } from "../../model/figure-actions";
import { setLetterOverride } from "../../model/figure-actions";
import type { FieldCommit } from "../../hooks/useFieldCommit";
import { TextField } from "./inputs/TextField";
import { ColorInputs, TRANSPARENT_HEX } from "./inputs/ColorField";
import { BoldItalicButtons } from "./inputs/BoldItalicButtons";
import { FONT_SELECT_OPTIONS } from "./inputs/font-options";

type LetterOverrideStyle = NonNullable<LetterOverride["style"]>;
type StyleField = keyof LetterOverrideStyle;
type StylePatch = { [K in StyleField]?: LetterOverrideStyle[K] | undefined };

/** Without words the letter is automatic again; its own style stays. */
export function withLetterText(
  override: LetterOverride | undefined,
  text: string,
): LetterOverride {
  const next: LetterOverride = {};
  if (text !== "") next.text = text;
  if (override?.style !== undefined) next.style = override.style;
  return next;
}

/**
 * `undefined` removes a field (i.e. switches it back to "use global"). The
 * reducer's `normalizeOverride` collapses an empty override to a delete, so
 * removing the last field drops the entry.
 */
export function withLetterStyle(
  override: LetterOverride | undefined,
  patch: StylePatch,
): LetterOverride {
  const style = Object.fromEntries(
    Object.entries({ ...override?.style, ...patch }).filter(
      ([, value]) => value !== undefined,
    ),
  ) as LetterOverrideStyle;
  const next: LetterOverride = {};
  if (override?.text !== undefined) next.text = override.text;
  if (Object.keys(style).length > 0) next.style = style;
  return next;
}

interface Props {
  panelId: string;
  /** Current override (may be undefined if the letter is fully derived). */
  override: LetterOverride | undefined;
  /** Derived label for this letter — shown as placeholder when no text override. */
  derivedText: string;
  /** Figure-wide letter style; supplies fallback values for un-overridden fields. */
  globalLetters: LetterStyle;
  dispatch: Dispatch<FigureAction>;
  commit: FieldCommit;
  /** Opens STYLE ▸ Letters, where the figure-wide values live. */
  onEditGlobalLetterStyle?: () => void;
}

export function LetterAnnoForm({
  panelId,
  override,
  derivedText,
  globalLetters,
  dispatch,
  commit,
  onEditGlobalLetterStyle,
}: Props): JSX.Element {
  const overrideStyle = override?.style;
  const overrideText = override?.text;

  /**
   * Fields that change together must come in one call: each call starts from
   * the rendered override, so a second one would undo the first.
   */
  function patchStyle(patch: StylePatch, immediate = false): void {
    dispatch(setLetterOverride(panelId, withLetterStyle(override, patch)));
    commit.markDirty();
    if (immediate) commit.flush();
  }

  function patchText(s: string): void {
    dispatch(setLetterOverride(panelId, withLetterText(override, s)));
    commit.markDirty();
  }

  function resetToGlobal(): void {
    dispatch(setLetterOverride(panelId, null));
    commit.markDirty();
    commit.flush();
  }

  function setOverrideEnabled(key: StyleField, enabled: boolean): void {
    if (!enabled) {
      patchStyle({ [key]: undefined }, true);
      return;
    }
    // Seed the override with the current global value so the visible field
    // doesn't jump on toggle (e.g. enabling color override starts from the
    // current global color, not from an arbitrary default).
    if (key === "bgColor") {
      patchStyle({ bgColor: globalLetters.bgColor ?? TRANSPARENT_HEX }, true);
    } else {
      patchStyle({ [key]: globalLetters[key] }, true);
    }
  }

  const colorOverridden = overrideStyle?.color !== undefined;
  const bgOverridden = overrideStyle?.bgColor !== undefined;
  const fontOverridden = overrideStyle?.font !== undefined;
  const sizeOverridden = overrideStyle?.sizePt !== undefined;
  const boldOverridden = overrideStyle?.bold !== undefined;
  const italicOverridden = overrideStyle?.italic !== undefined;

  // Un-overridden fields show the global value they currently inherit.
  const effColor = overrideStyle?.color ?? globalLetters.color;
  const effBg =
    overrideStyle?.bgColor ?? globalLetters.bgColor ?? TRANSPARENT_HEX;
  const effFont = overrideStyle?.font ?? globalLetters.font;
  const effSize = overrideStyle?.sizePt ?? globalLetters.sizePt;
  const effBold = overrideStyle?.bold ?? globalLetters.bold;
  const effItalic = overrideStyle?.italic ?? globalLetters.italic;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <TextField
        label="Text"
        value={overrideText ?? ""}
        placeholder={derivedText}
        onChange={patchText}
        onBlur={commit.flush}
      />

      <OverrideRow
        label="Font"
        overridden={fontOverridden}
        onToggle={(on) => setOverrideEnabled("font", on)}
      >
        <select
          aria-label="Font"
          className="input"
          value={effFont}
          onChange={(e) => patchStyle({ font: e.currentTarget.value }, true)}
          style={{ width: "100%" }}
        >
          {FONT_SELECT_OPTIONS.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </OverrideRow>

      <OverrideRow
        label="Size (pt)"
        overridden={sizeOverridden}
        onToggle={(on) => setOverrideEnabled("sizePt", on)}
      >
        <input
          type="number"
          aria-label="Size (pt)"
          className="input"
          value={effSize}
          min={4}
          max={144}
          onChange={(e) => {
            const raw = e.currentTarget.value;
            if (raw === "") return;
            const n = Number(raw);
            if (!Number.isFinite(n)) return;
            const clamped = Math.max(4, Math.min(144, n));
            patchStyle({ sizePt: clamped });
          }}
          onBlur={commit.flush}
          style={{ width: "100%" }}
        />
      </OverrideRow>

      <OverrideRow
        label="Style"
        overridden={boldOverridden || italicOverridden}
        onToggle={(on) => {
          const { bold, italic } = globalLetters;
          patchStyle(
            on ? { bold, italic } : { bold: undefined, italic: undefined },
            true,
          );
        }}
      >
        <BoldItalicButtons
          label="Letter style"
          bold={effBold}
          italic={effItalic}
          onChange={(p) => patchStyle(p, true)}
        />
      </OverrideRow>

      <OverrideRow
        label="Color"
        overridden={colorOverridden}
        onToggle={(on) => setOverrideEnabled("color", on)}
      >
        <ColorInputs
          label="Color"
          value={effColor}
          onChange={(c) => patchStyle({ color: c })}
          onBlur={commit.flush}
        />
      </OverrideRow>

      <OverrideRow
        label="Background"
        overridden={bgOverridden}
        onToggle={(on) => setOverrideEnabled("bgColor", on)}
      >
        <ColorInputs
          label="Background"
          value={effBg}
          allowAlpha
          onChange={(c) => patchStyle({ bgColor: c })}
          onBlur={commit.flush}
        />
      </OverrideRow>

      <button
        type="button"
        className="btn"
        onClick={resetToGlobal}
        style={{ marginTop: 4 }}
      >
        Reset to global
      </button>
      {onEditGlobalLetterStyle !== undefined && (
        <button
          type="button"
          className="link-button"
          onClick={onEditGlobalLetterStyle}
        >
          Edit global letter style…
        </button>
      )}
    </div>
  );
}

interface RowProps {
  label: string;
  overridden: boolean;
  onToggle: (on: boolean) => void;
  children: React.ReactNode;
}

function OverrideRow({
  label,
  overridden,
  onToggle,
  children,
}: RowProps): JSX.Element {
  return (
    <div
      className="field"
      style={{ display: "flex", flexDirection: "column", gap: 4 }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
        }}
      >
        <span className="field-label">{label}</span>
        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: 4,
            fontSize: 11,
            color: "var(--c-text-muted)",
            cursor: "pointer",
          }}
        >
          <input
            type="checkbox"
            aria-label={`Use global ${label.toLowerCase()}`}
            checked={!overridden}
            onChange={(e) => onToggle(!e.currentTarget.checked)}
          />
          Use global
        </label>
      </div>
      {children}
    </div>
  );
}
