import type { LetterOverride } from "./figure-state";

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
 * `undefined` removes a field, so that it follows the figure again. The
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
