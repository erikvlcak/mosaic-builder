/**
 * Font stacks offered by every font picker: the Letter and Text forms, the
 * Text tool's picker and the STYLE popovers. An option is labelled by its
 * first family.
 */
export const FONT_OPTIONS: readonly string[] = [
  "Arial, Helvetica, sans-serif",
  "Helvetica, Arial, sans-serif",
  "Times New Roman, serif",
  "Georgia, serif",
  "Courier New, monospace",
];

/** The same, for a `SelectField`. */
export const FONT_SELECT_OPTIONS = FONT_OPTIONS.map((font) => ({
  value: font,
  label: font.split(",")[0] ?? font,
}));
