import type { StyledKind } from "../model/own-style";

export const KIND_NAMES: Record<StyledKind, [one: string, several: string]> = {
  letter: ["letter", "letters"],
  text: ["text", "texts"],
  symbol: ["symbol", "symbols"],
  scalebar: ["scale bar", "scale bars"],
};
