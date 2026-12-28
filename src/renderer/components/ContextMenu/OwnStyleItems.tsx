import type { Dispatch } from "react";
import { resetOwnStyles, type FigureAction } from "../../model/figure-actions";
import type { StyledKind } from "../../model/own-style";
import { KIND_NAMES } from "../kind-names";
import type { MenuEnv } from "./DocumentMenu";
import { MenuItem } from "./menu-items";
import {
  FIELDS_OF,
  OwnStyleFields,
  styledElements,
  type StyledElement,
} from "./OwnStyleFields";

/** The style of one element, and the way back to the figure's. */
export function OwnStyleItems({
  kind,
  id,
  env: { state, dispatch },
}: {
  kind: StyledKind;
  /** Of an annotation, or `letter:<panel id>`. */
  id: string;
  env: Pick<MenuEnv, "state" | "dispatch">;
}): JSX.Element {
  const elements = styledElements(state, [id]);
  return (
    <>
      <OwnStyleFields
        elements={elements}
        fields={FIELDS_OF[kind]}
        dispatch={dispatch}
      />
      <ResetStyleItem
        label={`Reset this ${KIND_NAMES[kind][0]}`}
        elements={elements}
        dispatch={dispatch}
      />
    </>
  );
}

export function ResetStyleItem({
  label,
  elements,
  dispatch,
}: {
  label: string;
  elements: readonly StyledElement[];
  dispatch: Dispatch<FigureAction>;
}): JSX.Element {
  return (
    <MenuItem
      label={label}
      disabled={elements.every(({ own }) => Object.keys(own).length === 0)}
      onSelect={() => dispatch(resetOwnStyles(elements.map(({ id }) => id)))}
    />
  );
}
