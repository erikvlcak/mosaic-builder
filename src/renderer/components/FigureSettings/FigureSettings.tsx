import { useRef, type Dispatch, type ReactNode } from "react";
import { useFieldVisits } from "../../hooks/useFieldVisits";
import type { FigureSettingsView } from "../../hooks/useFigureSettings";
import { SYMBOL_SIZE_LIMITS, TEXT_SIZE_LIMITS } from "../../model/annotations";
import { isTransparentHex } from "../../model/color";
import {
  resetOwnStyles,
  resetToUniformGridAction,
  setGlobalStyle,
  setGutterColor,
  setGutterPx,
  setLetterPattern,
  setOuterGutter,
  type FigureAction,
} from "../../model/figure-actions";
import type { FigureState, LetterPattern } from "../../model/figure-state";
import type { GlobalAnnoStyle, TextStyle } from "../../model/global-style";
import { hasEqualTracks } from "../../model/grid-layout";
import { idsWithOwnStyle, type StyledKind } from "../../model/own-style";
import { BoldItalicButtons } from "../Properties/inputs/BoldItalicButtons";
import { CheckField, HALO_TITLE } from "../Properties/inputs/CheckField";
import { ColorField } from "../Properties/inputs/ColorField";
import { CornerField } from "../Properties/inputs/CornerField";
import { FONT_SELECT_OPTIONS } from "../Properties/inputs/font-options";
import { NumberField } from "../Properties/inputs/NumberField";
import { SelectField } from "../Properties/inputs/SelectField";
import { SymbolStyleControls } from "../Properties/SymbolStyleControls";
import { SettingsSection } from "./SettingsSection";

interface Props {
  state: FigureState;
  dispatch: Dispatch<FigureAction>;
  /** Turns what is uncommitted into an undo step. */
  onCommit: () => void;
  view: FigureSettingsView;
  onClose: () => void;
  footer?: ReactNode;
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

const PADDING_LIMITS = { min: 0, max: 48 };

const NAMES: Record<StyledKind, [one: string, several: string]> = {
  letter: ["letter", "letters"],
  text: ["text", "texts"],
  symbol: ["symbol", "symbols"],
  scalebar: ["scale bar", "scale bars"],
};

/** How one kind looks, and the two ways to change it. */
interface Look<S> {
  look: S;
  /** Part of a visit to a field. */
  set: (patch: Partial<S>) => void;
  /** A step of its own. */
  setAtOnce: (patch: Partial<S>) => void;
}

/**
 * Everything that is about the whole figure, and about nothing in it (one place
 * for settings, design D7 and D8).
 */
export function FigureSettings({
  state,
  dispatch,
  onCommit,
  view,
  onClose,
  footer,
}: Props): JSX.Element {
  // The style is set as a whole, and several events can come between two
  // renders: the second one must not take back the first.
  const style = useRef(state.globalStyle);
  style.current = state.globalStyle;

  function lookOf<K extends keyof GlobalAnnoStyle>(
    kind: K,
  ): Look<GlobalAnnoStyle[K]> {
    const set = (patch: Partial<GlobalAnnoStyle[K]>): void => {
      const look = { ...style.current[kind], ...patch };
      style.current = { ...style.current, [kind]: look };
      dispatch(setGlobalStyle(style.current));
    };
    return {
      look: state.globalStyle[kind],
      set,
      setAtOnce: (patch) => {
        onCommit();
        set(patch);
        onCommit();
      },
    };
  }

  function ownStyles(
    kind: StyledKind,
  ): { note: string; onReset: () => void } | null {
    const ids = idsWithOwnStyle(state, kind);
    if (ids.length === 0) return null;
    const [one, several] = NAMES[kind];
    return {
      note:
        ids.length === 1
          ? `1 ${one} has its own style`
          : `${ids.length} ${several} have their own style`,
      onReset: () => dispatch(resetOwnStyles(ids)),
    };
  }

  const letters = lookOf("letters");
  const text = lookOf("text");
  const symbols = lookOf("symbols");
  const bars = lookOf("scalebar");
  const areEqual = hasEqualTracks(state.layout);
  const visits = useFieldVisits(onCommit);

  return (
    <aside
      className="surface-sidebar-end figure-settings"
      aria-label="Figure settings"
    >
      <div className="figure-settings-header">
        <h2 className="section-heading">Figure settings</h2>
        <button
          type="button"
          className="btn btn-icon"
          aria-label="Close figure settings"
          title="Close figure settings"
          onClick={onClose}
        >
          ✕
        </button>
      </div>
      <div className="figure-settings-body" {...visits}>
        <SettingsSection
          id="letters"
          title="Letters"
          view={view}
          own={ownStyles("letter")}
        >
          <CheckField
            label="Show letters"
            checked={letters.look.enabled}
            onChange={(enabled) => letters.setAtOnce({ enabled })}
          />
          <SelectField
            label="Pattern"
            value={state.letterPattern}
            options={PATTERN_OPTIONS}
            onChange={(pattern) => dispatch(setLetterPattern(pattern))}
          />
          <WordsFields {...letters} group="Letter style" onCommit={onCommit} />
          <CornerField
            label="Corner"
            value={letters.look.corner}
            onChange={(corner) => letters.setAtOnce({ corner })}
          />
          <NumberField
            label="Padding"
            unit="px"
            value={letters.look.paddingPx}
            {...PADDING_LIMITS}
            onChange={(paddingPx) => letters.set({ paddingPx })}
          />
        </SettingsSection>
        <SettingsSection
          id="text"
          title="Text"
          view={view}
          own={ownStyles("text")}
        >
          <WordsFields {...text} group="Text style" onCommit={onCommit} />
        </SettingsSection>
        <SettingsSection
          id="symbols"
          title="Symbols"
          view={view}
          own={ownStyles("symbol")}
        >
          {/* Of the symbols that this is for, some can't be filled. */}
          <SymbolStyleControls
            value={symbols.look}
            canFill
            hasStroke
            onChange={symbols.set}
            onCommit={onCommit}
          />
          <NumberField
            label="Size of new symbols"
            unit="px"
            value={symbols.look.newSizePx}
            {...SYMBOL_SIZE_LIMITS}
            onChange={(newSizePx) => symbols.set({ newSizePx })}
          />
        </SettingsSection>
        <SettingsSection
          id="scalebars"
          title="Scale bars"
          view={view}
          own={ownStyles("scalebar")}
        >
          <SelectField
            label="Font"
            value={bars.look.font}
            options={FONT_SELECT_OPTIONS}
            onChange={(font) => bars.setAtOnce({ font })}
          />
          <NumberField
            label="Label size"
            unit="pt"
            value={bars.look.sizePt}
            min={4}
            max={48}
            onChange={(sizePt) => bars.set({ sizePt })}
          />
          <NumberField
            label="Thickness"
            unit="px"
            value={bars.look.thicknessPx}
            min={1}
            max={32}
            onChange={(thicknessPx) => bars.set({ thicknessPx })}
          />
          <ColorField
            label="Color"
            value={bars.look.color}
            onChange={(color) => bars.set({ color })}
          />
          <CheckField
            label="Halo"
            title={HALO_TITLE}
            checked={bars.look.halo}
            onChange={(halo) => bars.setAtOnce({ halo })}
          />
          <CornerField
            label="Corner"
            value={bars.look.corner}
            onChange={(corner) => bars.setAtOnce({ corner })}
          />
          <NumberField
            label="Padding"
            unit="px"
            value={bars.look.paddingPx}
            {...PADDING_LIMITS}
            onChange={(paddingPx) => bars.set({ paddingPx })}
          />
          <CheckField
            label="Show label"
            checked={bars.look.showLabel}
            onChange={(showLabel) => bars.setAtOnce({ showLabel })}
          />
        </SettingsSection>
        <SettingsSection id="gutter" title="Gutter" view={view}>
          <NumberField
            label="Width"
            unit="px"
            value={state.gutterPx}
            min={0}
            max={40}
            onChange={(px) => dispatch(setGutterPx(px))}
          />
          <ColorField
            label="Color"
            value={state.gutterColor}
            onChange={(color) => dispatch(setGutterColor(color.toUpperCase()))}
          />
          <CheckField
            label="Outer gutter"
            title="When off, panels reach the edge of the figure and the gutter only appears between them."
            checked={state.outerGutter}
            onChange={(outerGutter) => dispatch(setOuterGutter(outerGutter))}
          />
          <button
            type="button"
            className="btn"
            aria-disabled={areEqual}
            onClick={() => {
              if (!areEqual) dispatch(resetToUniformGridAction());
            }}
          >
            Make rows and columns equal
          </button>
        </SettingsSection>
        {footer}
      </div>
    </aside>
  );
}

/** What letters and text have in common. */
function WordsFields({
  look,
  set,
  setAtOnce,
  group,
  onCommit,
}: Look<TextStyle> & {
  /** Names Bold and Italic for assistive technology. */
  group: string;
  onCommit: () => void;
}): JSX.Element {
  return (
    <>
      <SelectField
        label="Font"
        value={look.font}
        options={FONT_SELECT_OPTIONS}
        onChange={(font) => setAtOnce({ font })}
      />
      <NumberField
        label="Size"
        unit="pt"
        value={look.sizePt}
        {...TEXT_SIZE_LIMITS}
        onChange={(sizePt) => set({ sizePt })}
      />
      <BoldItalicButtons
        label={group}
        bold={look.bold}
        italic={look.italic}
        onChange={setAtOnce}
      />
      <ColorField
        label="Color"
        value={look.color}
        onChange={(color) => set({ color })}
      />
      <ColorField
        label="Background"
        value={look.bgColor}
        allowAlpha
        onChange={(bgColor) => {
          set({ bgColor });
          // Its None button is a toggle. Typed, it ends the same visit.
          if (isTransparentHex(bgColor)) onCommit();
        }}
      />
      <CheckField
        label="Halo"
        title={HALO_TITLE}
        checked={look.halo}
        onChange={(halo) => setAtOnce({ halo })}
      />
    </>
  );
}
