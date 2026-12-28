import type { SymbolAnnotation, TextAnnotation } from "../../model/annotations";
import type { GlobalAnnoStyle } from "../../model/global-style";
import { symbolLook, textLook } from "../../model/own-style";

/** The value that all of them have, or null. */
function common<T>(values: readonly T[]): T | null {
  const [first] = values;
  if (first === undefined || values.some((v) => v !== first)) return null;
  return first;
}

export function commonColor(
  annos: readonly (TextAnnotation | SymbolAnnotation)[],
  shared: GlobalAnnoStyle,
): string | null {
  return common(
    annos.map((a) => {
      const look =
        a.kind === "text" ? textLook(shared, a) : symbolLook(shared, a);
      return look.color.toUpperCase();
    }),
  );
}
