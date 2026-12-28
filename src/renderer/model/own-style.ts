/**
 * What a single letter, text, symbol or scale bar sets itself, and how it looks
 * with that. A field that is absent follows the figure, one setting at a time
 * (one place for settings, design D9). Whoever draws, measures or shows an
 * element asks a `…Look` function, never its `style`.
 */

import type {
  Annotation,
  ScaleBarAnnotation,
  SymbolAnnotation,
  TextAnnotation,
} from "./annotations";
import type { FigureState, LetterOverride } from "./figure-state";
import type {
  GlobalAnnoStyle,
  LetterStyle,
  ScaleBarStyle,
  SymbolStyle,
  TextStyle,
} from "./global-style";

export type StyledKind = "letter" | "text" | "symbol" | "scalebar";

/** A letter's id is this and the id of its panel. */
export const LETTER_PREFIX = "letter:";

/**
 * The settings that a single element can have. The types, the reducer and the
 * project file all go by these lists.
 */
export const OWN_FIELDS = {
  letter: [
    "font",
    "sizePt",
    "bold",
    "italic",
    "color",
    "bgColor",
    "halo",
    "corner",
  ],
  text: ["font", "sizePt", "bold", "italic", "color", "bgColor", "halo"],
  symbol: ["fillMode", "strokeStyle", "strokeWidthPx", "color", "halo"],
  scalebar: [
    "font",
    "sizePt",
    "thicknessPx",
    "color",
    "halo",
    "corner",
    "showLabel",
  ],
} as const satisfies Record<StyledKind, readonly string[]>;

type FieldOf<K extends StyledKind> = (typeof OWN_FIELDS)[K][number];

export type OwnLetterStyle = Partial<Pick<LetterStyle, FieldOf<"letter">>>;
export type OwnTextStyle = Partial<Pick<TextStyle, FieldOf<"text">>>;
export type OwnSymbolStyle = Partial<Pick<SymbolStyle, FieldOf<"symbol">>>;
export type OwnScaleBarStyle = Partial<
  Pick<ScaleBarStyle, FieldOf<"scalebar">>
>;

interface OwnStyles {
  letter: OwnLetterStyle;
  text: OwnTextStyle;
  symbol: OwnSymbolStyle;
  scalebar: OwnScaleBarStyle;
}

type AnyOwnStyle = OwnLetterStyle &
  OwnTextStyle &
  OwnSymbolStyle &
  OwnScaleBarStyle;

/** Of any kinds together. `undefined` lets a setting follow the figure again. */
export type OwnStylePatch = {
  [F in keyof AnyOwnStyle]?: AnyOwnStyle[F] | undefined;
};

/** The figure's style itself when nothing is own: this runs on every frame. */
function withOwn<S extends object, O extends Partial<S>>(
  shared: S,
  own: O | undefined,
): S {
  return own === undefined ? shared : { ...shared, ...own };
}

export const letterLook = (
  shared: GlobalAnnoStyle,
  override: LetterOverride | undefined,
): LetterStyle => withOwn(shared.letters, override?.style);

export const textLook = (
  shared: GlobalAnnoStyle,
  a: TextAnnotation,
): TextStyle => withOwn(shared.text, a.style);

export const symbolLook = (
  shared: GlobalAnnoStyle,
  a: SymbolAnnotation,
): SymbolStyle => withOwn(shared.symbols, a.style);

export const scaleBarLook = (
  shared: GlobalAnnoStyle,
  a: ScaleBarAnnotation,
): ScaleBarStyle => withOwn(shared.scalebar, a.style);

/**
 * `own` with the patch, and only with what the kind has. Undefined when nothing
 * is left: an empty style would make a figure differ from the one it equals.
 */
export function patchedStyle<K extends StyledKind>(
  kind: K,
  own: OwnStyles[K] | undefined,
  patch: OwnStylePatch,
): OwnStyles[K] | undefined {
  const all: Record<string, unknown> = { ...own, ...patch };
  const kept = OWN_FIELDS[kind]
    .filter((field) => all[field] !== undefined)
    .map((field) => [field, all[field]] as const);
  return kept.length === 0
    ? undefined
    : (Object.fromEntries(kept) as OwnStyles[K]);
}

export function withStyle<A extends Annotation>(
  a: A,
  style: A["style"] | undefined,
): A {
  const { style: _was, ...rest } = a;
  return (style === undefined ? rest : { ...rest, style }) as A;
}

/** Null for a letter that has nothing of its own, which has no entry. */
export function letterOverride(
  text: string | undefined,
  style: OwnLetterStyle | undefined,
): LetterOverride | null {
  const hasText = text !== undefined && text !== "";
  if (!hasText && style === undefined) return null;
  return {
    ...(hasText ? { text } : {}),
    ...(style !== undefined ? { style } : {}),
  };
}

/**
 * The sizes they are drawn with: of letters and texts in pt, of symbols in px.
 * A scale bar has none, because its length is a measurement.
 */
export function sizesOf(
  { annotations, panels, letterOverrides, globalStyle }: FigureState,
  ids: readonly string[],
): Map<string, number> {
  const all: [string, number][] = [
    ...panels.map(({ id }): [string, number] => [
      LETTER_PREFIX + id,
      letterLook(globalStyle, letterOverrides[id]).sizePt,
    ]),
    ...annotations.flatMap((a): [string, number][] => {
      if (a.kind === "text") return [[a.id, textLook(globalStyle, a).sizePt]];
      return a.kind === "symbol" ? [[a.id, a.sizePx]] : [];
    }),
  ];
  return new Map(all.filter(([id]) => ids.includes(id)));
}

/** Also those on hidden panels and out of view. */
export function idsWithOwnStyle(
  { annotations, panels, letterOverrides }: FigureState,
  kind: StyledKind,
): string[] {
  if (kind === "letter") {
    return panels
      .filter(({ id }) => letterOverrides[id]?.style !== undefined)
      .map(({ id }) => LETTER_PREFIX + id);
  }
  return annotations
    .filter((a) => a.kind === kind && a.style !== undefined)
    .map(({ id }) => id);
}
