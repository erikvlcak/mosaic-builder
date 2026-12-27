import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  PLACEHOLDER_COLORS,
  type PlaceholderColors,
} from "../../src/renderer/render/draw-figure";

const css = readFileSync(
  path.join(__dirname, "../../src/renderer/styles.css"),
  "utf8",
);

type Tokens = Record<string, string>;

function tokensAfter(selector: string): Tokens {
  const from = css.indexOf(`${selector} {`);
  const block = css.slice(from, css.indexOf("}", from));
  return Object.fromEntries(
    [...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!]),
  );
}

const LIGHT = tokensAfter(":root");
const DARK = tokensAfter(':root[data-theme="dark"]');

type Rgb = [number, number, number];

/** Of a color that can be see-through, over an opaque one. */
function over(color: string, ground: Rgb = [0, 0, 0]): Rgb {
  const hex = /^#(\w\w)(\w\w)(\w\w)$/.exec(color);
  if (hex !== null) return hex.slice(1).map((c) => parseInt(c, 16)) as Rgb;
  const [r, g, b, a] = color.match(/[\d.]+/g)!.map(Number) as [...Rgb, number];
  return [r, g, b].map((c, i) => c * a + ground[i]! * (1 - a)) as Rgb;
}

function contrast(a: Rgb, b: Rgb): number {
  const luminance = (rgb: Rgb): number => {
    const [r, g, b2] = rgb.map((c) => {
      const s = c / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    }) as Rgb;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b2;
  };
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [
    number,
    number,
  ];
  return (light + 0.05) / (dark + 0.05);
}

// WCAG 2.1 AA, 1.4.3, which the design of the dark theme asks for.
describe.each([
  ["light", LIGHT],
  ["dark", DARK],
])("text in the %s theme has a contrast of 4.5 : 1", (theme, tokens) => {
  const surfaces = ["c-surface", "c-surface-muted", "c-surface-sunken"];
  const of = (name: string): string => tokens[name]!;

  it.each(["c-text", "c-text-muted", "c-text-faint"])("--%s", (text) => {
    for (const surface of surfaces) {
      const ratio = contrast(over(of(text)), over(of(surface)));
      expect(ratio, surface).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("on a blue button", () => {
    for (const fill of ["c-accent-fill", "c-accent-fill-hover"]) {
      const ratio = contrast(over(of("c-on-accent")), over(of(fill)));
      expect(ratio, fill).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("on the chosen one of several buttons, and as a link", () => {
    const text = over(of("c-accent-text"));
    for (const surface of surfaces) {
      const ground = over(of(surface));
      const soft = over(of("c-accent-soft"), ground);
      expect(contrast(text, soft), surface).toBeGreaterThanOrEqual(4.5);
      expect(contrast(text, ground), surface).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("in an empty panel", () => {
    const { fill, label, caption }: PlaceholderColors =
      PLACEHOLDER_COLORS[theme as "light" | "dark"];
    for (const text of [label, caption]) {
      expect(contrast(over(text), over(fill))).toBeGreaterThanOrEqual(4.5);
    }
  });
});

it("both sets of the dark theme are the same", () => {
  expect(tokensAfter(':root:not([data-theme="light"])')).toEqual(DARK);
});

it("the system's own controls follow the theme", () => {
  expect(css.match(/color-scheme: \w+;/g)).toEqual([
    "color-scheme: light;",
    "color-scheme: dark;",
    "color-scheme: dark;",
  ]);
});
