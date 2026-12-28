import {
  useLayoutEffect,
  useRef,
  type Dispatch,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  TEXT_SIZE_LIMITS,
  type FillMode,
  type StrokeStyle,
} from "../../model/annotations";
import { setOwnStyle, type FigureAction } from "../../model/figure-actions";
import type { FigureState } from "../../model/figure-state";
import {
  LETTER_PREFIX,
  letterLook,
  OWN_FIELDS,
  scaleBarLook,
  symbolLook,
  textLook,
  type OwnStylePatch,
  type StyledKind,
} from "../../model/own-style";
import { canFillSymbol } from "../../symbols/library";
import { BoldItalicButtons } from "../Properties/inputs/BoldItalicButtons";
import { ColorField } from "../Properties/inputs/ColorField";
import { CornerField } from "../Properties/inputs/CornerField";
import { FONT_SELECT_OPTIONS } from "../Properties/inputs/font-options";
import { SelectField } from "../Properties/inputs/SelectField";
import { useMenu } from "./ContextMenu";
import {
  MenuButton,
  MenuCheck,
  MenuFields,
  MenuRow,
  MenuStepper,
} from "./menu-items";
import { firstControl, goTo } from "./menu-keys";

export interface StyledElement {
  id: string;
  kind: StyledKind;
  /** What it sets itself. */
  own: OwnStylePatch;
  /** What it is drawn with: a shape without an inside is always outlined. */
  look: OwnStylePatch;
  canFill: boolean;
}

export type OwnStyleField = keyof OwnStylePatch;

/** What the window of one element shows, in this order. */
export const FIELDS_OF: Record<StyledKind, readonly OwnStyleField[]> =
  OWN_FIELDS;

/** Of annotations and of letters (`letter:<panel id>`). */
export function styledElements(
  { panels, letterOverrides, annotations, globalStyle }: FigureState,
  ids: readonly string[],
): StyledElement[] {
  const letters = panels
    .filter((panel) => ids.includes(LETTER_PREFIX + panel.id))
    .map((panel): StyledElement => {
      const override = letterOverrides[panel.id];
      return {
        id: LETTER_PREFIX + panel.id,
        kind: "letter",
        own: override?.style ?? {},
        look: letterLook(globalStyle, override),
        canFill: false,
      };
    });
  const others = annotations
    .filter((a) => ids.includes(a.id))
    .map((a): StyledElement => {
      const { id, kind, style: own = {} } = a;
      const element = { id, kind, own, canFill: false };
      if (a.kind === "text") {
        return { ...element, look: textLook(globalStyle, a) };
      }
      if (a.kind === "scalebar") {
        return { ...element, look: scaleBarLook(globalStyle, a) };
      }
      const look = symbolLook(globalStyle, a);
      return canFillSymbol(a.symbolId)
        ? { ...element, look, canFill: true }
        : { ...element, look: { ...look, fillMode: "outlined" } };
    });
  return [...letters, ...others];
}

const FILL_MODES: readonly [FillMode, string][] = [
  ["filled", "Filled"],
  ["outlined", "Outlined"],
];
const STROKE_STYLES: readonly [StrokeStyle, string][] = [
  ["solid", "Solid"],
  ["dashed", "Dashed"],
  ["dotted", "Dotted"],
];
const LABEL_SIZE_LIMITS = { min: 4, max: 48 };
const THICKNESS_LIMITS = { min: 1, max: 32 };
/** An outline of 0 would leave nothing of the symbol to see or to click. */
const STROKE_WIDTH_LIMITS = { min: 0.5, max: 32 };

/** The value that all have, or null. A color is the same in small letters. */
export function commonValue<T>(values: readonly T[]): NonNullable<T> | null {
  const [first, ...others] = values;
  const same = (value: unknown): unknown =>
    typeof value === "string" ? value.toUpperCase() : value;
  return others.every((value) => same(value) === same(first))
    ? (first ?? null)
    : null;
}

const common = <F extends OwnStyleField>(
  elements: readonly StyledElement[],
  field: F,
): NonNullable<OwnStylePatch[F]> | null =>
  commonValue(elements.map(({ look }) => look[field]));

interface Props {
  elements: readonly StyledElement[];
  /** "bold" is one row with "italic". */
  fields: readonly OwnStyleField[];
  dispatch: Dispatch<FigureAction>;
}

/**
 * The style of one element, or what several of them have in common (one place
 * for settings, design D8 and D9). A setting that is an element's own has a
 * Reset beside it (D10).
 */
export function OwnStyleFields({
  elements,
  fields,
  dispatch,
}: Props): JSX.Element {
  const menu = useMenu();
  const shown = <F extends OwnStyleField>(field: F) => common(elements, field);

  function set(patch: OwnStylePatch, of = elements): void {
    dispatch(
      setOwnStyle(
        of.map(({ id }) => id),
        patch,
      ),
    );
  }

  /** What a list or a button offers. The one that is shown changes nothing. */
  function choose<F extends OwnStyleField>(
    field: F,
    value: NonNullable<OwnStylePatch[F]>,
    of = elements,
  ): void {
    if (value === common(of, field)) return;
    menu.run(() => set({ [field]: value }, of));
  }

  function row(
    label: string,
    covers: readonly OwnStyleField[],
    control: ReactElement,
  ): JSX.Element {
    return (
      <OwnRow
        key={label}
        label={label}
        isOwn={elements.some(({ own }) =>
          covers.some((field) => own[field] !== undefined),
        )}
        onReset={() =>
          menu.run(() =>
            set(Object.fromEntries(covers.map((field) => [field, undefined]))),
          )
        }
      >
        {control}
      </OwnRow>
    );
  }

  function check(label: string, field: "halo" | "showLabel"): JSX.Element {
    return row(
      label,
      [field],
      <MenuCheck
        label={label}
        checked={shown(field)}
        onChange={(value) => set({ [field]: value })}
      />,
    );
  }

  function rowOf(field: OwnStyleField): JSX.Element | null {
    // A setting of outlines only.
    const isFilled = elements.every(({ look }) => look.fillMode === "filled");
    switch (field) {
      case "font":
        return row(
          "Font",
          [field],
          <MenuFields>
            <SelectField
              label="Font"
              value={shown(field)}
              options={FONT_SELECT_OPTIONS}
              onChange={(font) => choose(field, font)}
            />
          </MenuFields>,
        );
      case "sizePt": {
        const isBar = elements.every(({ kind }) => kind === "scalebar");
        const label = isBar ? "Label size" : "Size";
        return row(
          label,
          [field],
          <MenuStepper
            label={label}
            value={shown(field)}
            step={1}
            {...(isBar ? LABEL_SIZE_LIMITS : TEXT_SIZE_LIMITS)}
            unit="pt"
            onChange={(sizePt) => set({ sizePt })}
          />,
        );
      }
      case "bold":
        return row(
          "Bold and italic",
          ["bold", "italic"],
          <MenuFields>
            <div className="field">
              <span className="field-label">
                {(shown("bold") === null || shown("italic") === null) && (
                  // The buttons say it themselves.
                  <span className="mixed-note" aria-hidden="true">
                    Mixed
                  </span>
                )}
              </span>
              <BoldItalicButtons
                label="Bold and italic"
                bold={shown("bold")}
                italic={shown("italic")}
                onChange={(p) => menu.run(() => set(p))}
              />
            </div>
          </MenuFields>,
        );
      case "italic":
        return null;
      case "color":
        return row(
          "Color",
          [field],
          <MenuFields>
            <ColorField
              label="Color"
              value={shown(field)}
              onChange={(color) => set({ color })}
            />
          </MenuFields>,
        );
      case "bgColor":
        return row(
          "Background",
          [field],
          <MenuFields>
            <ColorField
              label="Background"
              value={shown(field)}
              allowAlpha
              onChange={(bgColor) => set({ bgColor })}
              onToggleNone={(bgColor) => menu.run(() => set({ bgColor }))}
            />
          </MenuFields>,
        );
      case "halo":
        return check("Halo", field);
      case "showLabel":
        return check("Show label", field);
      case "corner":
        return row(
          "Corner",
          [field],
          <MenuFields>
            <CornerField
              label="Corner"
              value={shown(field)}
              // Also the one that is shown: the bar then keeps it (D11).
              onChange={(corner) => menu.run(() => set({ corner }))}
            />
          </MenuFields>,
        );
      case "thicknessPx":
        return row(
          "Thickness",
          [field],
          <MenuStepper
            label="Thickness"
            value={shown(field)}
            step={1}
            {...THICKNESS_LIMITS}
            unit="px"
            onChange={(thicknessPx) => set({ thicknessPx })}
          />,
        );
      case "fillMode": {
        const fillable = elements.filter(({ canFill }) => canFill);
        const isGray = fillable.length === 0;
        const mode = common(isGray ? elements : fillable, field);
        return row(
          "Fill",
          [field],
          <MenuRow label="Fill" isMixed={mode === null}>
            {FILL_MODES.map(([value, label]) => (
              <MenuButton
                key={value}
                label={label}
                pressed={mode === value}
                disabled={isGray}
                onPress={() => choose(field, value, fillable)}
              />
            ))}
          </MenuRow>,
        );
      }
      case "strokeStyle":
        return row(
          "Stroke style",
          [field],
          <MenuRow label="Stroke style" isMixed={shown(field) === null}>
            {STROKE_STYLES.map(([value, label]) => (
              <MenuButton
                key={value}
                label={label}
                pressed={shown(field) === value}
                disabled={isFilled}
                onPress={() => choose(field, value)}
              />
            ))}
          </MenuRow>,
        );
      case "strokeWidthPx":
        return row(
          "Stroke width",
          [field],
          <MenuStepper
            label="Stroke width"
            value={shown(field)}
            step={0.5}
            {...STROKE_WIDTH_LIMITS}
            unit="px"
            disabled={isFilled}
            onChange={(strokeWidthPx) => set({ strokeWidthPx })}
          />,
        );
      default: {
        const _exhaustive: never = field;
        return _exhaustive;
      }
    }
  }

  return <>{fields.map(rowOf)}</>;
}

/** Keeps the place of its Reset free, or the field would change its width. */
function OwnRow({
  label,
  isOwn,
  onReset,
  children,
}: {
  label: string;
  isOwn: boolean;
  onReset: () => void;
  children: ReactNode;
}): JSX.Element {
  const rowRef = useRef<HTMLDivElement | null>(null);
  const isResetFocused = useRef(false);

  useLayoutEffect(() => {
    const row = rowRef.current;
    if (isOwn || !isResetFocused.current || row === null) return;
    // The Reset is gone, and would take the menu's keys along.
    isResetFocused.current = false;
    const field = row.querySelector<HTMLElement>("input, select");
    const next = field ?? firstControl(row);
    if (next !== null) goTo(next);
  }, [isOwn]);

  return (
    <div className="own-row" ref={rowRef}>
      {children}
      <span className="own-reset">
        {isOwn && (
          <button
            type="button"
            className="link-button"
            aria-label={`Reset ${label.toLowerCase()}`}
            onClick={onReset}
            onFocus={() => (isResetFocused.current = true)}
            onBlur={() => (isResetFocused.current = false)}
          >
            Reset
          </button>
        )}
      </span>
    </div>
  );
}
