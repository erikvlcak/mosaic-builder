import type { Dispatch } from "react";
import type { FigureAction } from "../../model/figure-actions";
import {
  clearAllLetterOverrides,
  setGlobalStyle,
  setLetterPattern,
  setLettersEnabled,
} from "../../model/figure-actions";
import type { FigureState, LetterPattern } from "../../model/figure-state";
import type { LetterStyle } from "../../model/global-style";
import type { FieldCommit } from "../../hooks/useFieldCommit";
import { NumberField } from "../Properties/inputs/NumberField";
import {
  ColorField,
  TRANSPARENT_HEX,
  isTransparentHex,
} from "../Properties/inputs/ColorField";
import { CornerField } from "../Properties/inputs/CornerField";
import { SelectField } from "../Properties/inputs/SelectField";
import { FONT_OPTIONS } from "../Properties/inputs/font-options";

interface Props {
  state: FigureState;
  dispatch: Dispatch<FigureAction>;
  commit: FieldCommit;
}

const PATTERN_OPTIONS: ReadonlyArray<{ value: LetterPattern; label: string }> =
  [
    { value: "uppercase", label: "A, B, C…" },
    { value: "lowercase", label: "a, b, c…" },
    { value: "numeric", label: "1, 2, 3…" },
    { value: "uppercase-paren", label: "(A), (B)…" },
    { value: "uppercase-bracket", label: "[A], [B]…" },
    { value: "rowcol-mixed", label: "1a, 1b… 2a, 2b…" },
  ];

const FONT_SELECT_OPTIONS = FONT_OPTIONS.map((f) => ({
  value: f,
  label: f.split(",")[0] ?? f,
}));

/**
 * Body of STYLE ▸ Letters: every figure-wide `LetterStyle` field (design
 * D5). Style fields dispatch the transient `setGlobalStyle` and seal through
 * `commit`, so a typed value becomes one undo step on blur; the toggle,
 * pattern and reset are discrete history actions.
 */
export function LettersStylePopover({
  state,
  dispatch,
  commit,
}: Props): JSX.Element {
  const letters = state.globalStyle.letters;

  function patch(p: Partial<LetterStyle>, immediate = false): void {
    dispatch(
      setGlobalStyle({
        ...state.globalStyle,
        letters: { ...letters, ...p },
      }),
    );
    commit.markDirty();
    if (immediate) commit.flush();
  }

  return (
    <>
      <label className="checkbox-row popover-title">
        <input
          type="checkbox"
          checked={letters.enabled}
          onChange={(e) => {
            dispatch(setLettersEnabled(e.currentTarget.checked));
            commit.flush();
          }}
          data-testid="anno-letters-toggle"
        />
        Panel letters
      </label>
      <SelectField
        label="Pattern"
        value={state.letterPattern}
        options={PATTERN_OPTIONS}
        onChange={(pattern) => {
          dispatch(setLetterPattern(pattern));
          commit.flush();
        }}
      />
      <SelectField
        label="Font"
        value={letters.font}
        options={FONT_SELECT_OPTIONS}
        onChange={(font) => patch({ font }, true)}
      />
      <NumberField
        label="Size (pt)"
        value={letters.sizePt}
        min={4}
        max={144}
        onChange={(sizePt) => patch({ sizePt })}
        onBlur={commit.flush}
      />
      <div className="field">
        <span className="field-label">Style</span>
        <div className="seg" role="group" aria-label="Letter style">
          <button
            type="button"
            className="btn"
            aria-label="Bold"
            aria-pressed={letters.bold}
            title="Bold"
            onClick={() => patch({ bold: !letters.bold }, true)}
            style={{ fontWeight: 700, minWidth: 32 }}
          >
            B
          </button>
          <button
            type="button"
            className="btn"
            aria-label="Italic"
            aria-pressed={letters.italic}
            title="Italic"
            onClick={() => patch({ italic: !letters.italic }, true)}
            style={{ fontStyle: "italic", minWidth: 32 }}
          >
            I
          </button>
        </div>
      </div>
      <ColorField
        label="Color"
        value={letters.color}
        onChange={(color) => patch({ color })}
        onBlur={commit.flush}
      />
      <ColorField
        label="Background"
        value={letters.bgColor ?? TRANSPARENT_HEX}
        allowAlpha
        onChange={(bgColor) => {
          if (!isTransparentHex(bgColor)) {
            patch({ bgColor });
            return;
          }
          if (letters.bgColor === undefined) return;
          const { bgColor: _drop, ...rest } = letters;
          dispatch(setGlobalStyle({ ...state.globalStyle, letters: rest }));
          commit.markDirty();
          commit.flush();
        }}
        onBlur={commit.flush}
      />
      <label className="checkbox-row">
        <input
          type="checkbox"
          aria-label="Halo"
          checked={letters.halo === true}
          onChange={(e) => patch({ halo: e.currentTarget.checked }, true)}
        />
        Halo (outline for contrast)
      </label>
      <CornerField
        label="Default corner"
        value={letters.corner}
        onChange={(corner) => patch({ corner }, true)}
      />
      <NumberField
        label="Padding (px)"
        value={letters.paddingPx}
        min={0}
        max={48}
        onChange={(paddingPx) => patch({ paddingPx })}
        onBlur={commit.flush}
      />
      {Object.keys(state.letterOverrides).length > 0 && (
        <button
          type="button"
          className="btn"
          title="Pattern controls auto-generated labels; letters with manual overrides are unaffected. Reset to re-apply the pattern everywhere."
          onClick={() => {
            dispatch(clearAllLetterOverrides());
            commit.flush();
          }}
        >
          Reset all letter overrides
        </button>
      )}
    </>
  );
}
