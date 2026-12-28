/**
 * What a color is seen on with a contrast of at least 3 : 1 (WCAG 2.1, 1.4.11):
 * the app's light surface, its dark one, or either, so that the theme decides.
 */
export type Ground = "light" | "dark" | "either";

const MIN_CONTRAST = 3;
/** Of `--c-surface` in the two themes, #FFFFFF and #1E232B. */
const LIGHT_LUMINANCE = 1;
const DARK_LUMINANCE = 0.0165;

function luminance(color: string): number | null {
  const hex = /^#([0-9a-f]{6})/i.exec(color)?.[1];
  if (hex === undefined) return null;
  const linear = (at: number): number => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(0) + 0.7152 * linear(2) + 0.0722 * linear(4);
}

export function groundFor(color: string): Ground {
  const own = luminance(color);
  if (own === null) return "either";
  if ((LIGHT_LUMINANCE + 0.05) / (own + 0.05) < MIN_CONTRAST) return "dark";
  if ((own + 0.05) / (DARK_LUMINANCE + 0.05) < MIN_CONTRAST) return "light";
  return "either";
}

/** "None", as a color that is stored like any other. */
export const TRANSPARENT_HEX = "#FFFFFF00";

export function isTransparentHex(color: string): boolean {
  return /^#[0-9a-f]{6}00$/i.test(color);
}
