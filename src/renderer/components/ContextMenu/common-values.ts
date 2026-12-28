import type { Annotation } from "../../model/annotations";

/** The value that all of them have, or null. */
function common<T>(values: readonly T[]): T | null {
  const [first] = values;
  if (first === undefined || values.some((v) => v !== first)) return null;
  return first;
}

/** Scale bars have theirs from the figure's style. */
export function commonColor(annos: readonly Annotation[]): string | null {
  return common(
    annos.flatMap((a) =>
      a.kind === "scalebar" ? [] : [a.color.toUpperCase()],
    ),
  );
}
