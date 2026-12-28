import type { FillMode, StrokeStyle } from "../../../model/annotations";

export const FILL_MODES: readonly { value: FillMode; label: string }[] = [
  { value: "filled", label: "Filled" },
  { value: "outlined", label: "Outlined" },
];

export const STROKE_STYLES: readonly { value: StrokeStyle; label: string }[] = [
  { value: "solid", label: "Solid" },
  { value: "dashed", label: "Dashed" },
  { value: "dotted", label: "Dotted" },
];
