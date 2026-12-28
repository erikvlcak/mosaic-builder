import { useState } from "react";
import {
  figureReducer,
  resetOwnStyles,
  scaleSizes,
  setOwnStyle,
} from "../../model/figure-actions";
import { sizesOf, type StyledKind } from "../../model/own-style";
import {
  AllOfKindItems,
  DeleteItem,
  DuplicateItem,
  type AnnotationEnv,
} from "./AnnotationMenus";
import { MenuDivider, MenuItem, MenuStepper } from "./menu-items";
import {
  FIELDS_OF,
  OwnStyleFields,
  styledElements,
  type OwnStyleField,
  type StyledElement,
} from "./OwnStyleFields";
import { LengthFields } from "./ScaleBarMenu";
import { SymbolFields } from "./SymbolMenu";

const THESE: Record<StyledKind, string> = {
  letter: "letters",
  text: "texts",
  symbol: "symbols",
  scalebar: "scale bars",
};
const SHARED_FIELDS: readonly OwnStyleField[] = ["color", "halo"];

/**
 * The window of several annotations and letters: what they have in common (one
 * place for settings, design D4).
 */
export function SeveralMenu({
  ids,
  env,
}: {
  ids: readonly string[];
  env: AnnotationEnv;
}): JSX.Element {
  const { state, dispatch } = env;
  const elements = styledElements(state, ids);
  const has = (kind: StyledKind): boolean =>
    elements.some((element) => element.kind === kind);
  const [first] = elements;
  const kind =
    first !== undefined && elements.every((el) => el.kind === first.kind)
      ? first.kind
      : null;
  const annos = state.annotations.filter((a) => ids.includes(a.id));
  const fields = kind === null ? SHARED_FIELDS : FIELDS_OF[kind];
  // Below "Size" where there is one.
  const scaleAt = fields.includes("sizePt")
    ? fields.indexOf("sizePt") + 1
    : fields.length;
  const sizeScale = <SizeScale elements={elements} env={env} />;
  return (
    <>
      {kind === "symbol" && (
        <SymbolFields
          annos={annos.filter((a) => a.kind === "symbol")}
          state={state}
          dispatch={dispatch}
          belowSize={sizeScale}
        />
      )}
      {kind === "scalebar" && (
        <LengthFields
          annos={annos.filter((a) => a.kind === "scalebar")}
          state={state}
          dispatch={dispatch}
        />
      )}
      <OwnStyleFields
        elements={elements}
        fields={fields.slice(0, scaleAt)}
        dispatch={dispatch}
      />
      {kind !== "symbol" && sizeScale}
      <OwnStyleFields
        elements={elements}
        fields={fields.slice(scaleAt)}
        dispatch={dispatch}
      />
      <MenuItem
        label={`Reset these ${kind === null ? "annotations" : THESE[kind]}`}
        disabled={elements.every(({ own }) => Object.keys(own).length === 0)}
        onSelect={() => dispatch(resetOwnStyles(ids))}
      />
      <MenuDivider />
      {/* A scale bar belongs to its image, and a letter to its panel. */}
      {kind !== "scalebar" && (
        <DuplicateItem
          ids={ids}
          env={env}
          disabled={!has("text") && !has("symbol")}
        />
      )}
      <DeleteItem
        label="Delete all"
        ids={ids}
        env={env}
        disabled={annos.length === 0}
      />
      {kind !== null && <AllOfKindItems kind={kind} ids={ids} env={env} />}
    </>
  );
}

/** Resizes letters, text and symbols in proportion. */
function SizeScale({
  elements,
  env: { state, dispatch },
}: {
  elements: readonly StyledElement[];
  env: AnnotationEnv;
}): JSX.Element | null {
  const start = () => ({
    percent: 100,
    sizes: sizesOf(
      state,
      elements.map(({ id }) => id),
    ),
    /** Those that have the figure's size. */
    following: elements
      .filter(({ own }) => own.sizePt === undefined)
      .map(({ id }) => id),
  });
  const [scaling, setScaling] = useState(start);
  const { percent, sizes, following } = scaling;
  // Something else has changed the sizes, such as "Size" or Undo.
  if (figureReducer(state, scaleSizes(sizes, percent)) !== state) {
    setScaling(start());
  }

  if (sizes.size === 0) return null;
  return (
    <MenuStepper
      label="Size scale (%)"
      value={percent}
      step={5}
      min={10}
      max={400}
      onChange={(next) => {
        setScaling({ ...scaling, percent: next });
        dispatch(scaleSizes(sizes, next));
        // Back at the start: nobody asked for a size of their own.
        if (next === 100)
          dispatch(setOwnStyle(following, { sizePt: undefined }));
      }}
    />
  );
}
