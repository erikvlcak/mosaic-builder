import { useId, type Dispatch, type ReactNode } from "react";
import {
  SYMBOL_SIZE_LIMITS,
  type SymbolAnnotation,
} from "../../model/annotations";
import {
  bulkUpdateAnnos,
  resetOwnStyles,
  type FigureAction,
} from "../../model/figure-actions";
import type { FigureState } from "../../model/figure-state";
import { symbolLook } from "../../model/own-style";
import { SymbolGrid } from "../Properties/SymbolGrid";
import {
  AllOfKindItems,
  DeleteItem,
  DuplicateItem,
  type AnnotationEnv,
} from "./AnnotationMenus";
import { useMenu } from "./ContextMenu";
import { MenuDivider, MenuFields, MenuItem, MenuStepper } from "./menu-items";
import {
  commonValue,
  FIELDS_OF,
  OwnStyleFields,
  styledElements,
} from "./OwnStyleFields";

/** A symbol's menu (one place for settings, design D8). */
export function SymbolMenu({
  anno,
  env,
}: {
  anno: SymbolAnnotation;
  env: AnnotationEnv;
}): JSX.Element {
  const { state, dispatch } = env;
  const ids = [anno.id];
  return (
    <>
      <SymbolFields annos={[anno]} state={state} dispatch={dispatch} />
      <OwnStyleFields
        elements={styledElements(state, ids)}
        fields={FIELDS_OF.symbol}
        dispatch={dispatch}
      />
      <MenuItem
        label="Reset this symbol"
        disabled={anno.style === undefined}
        onSelect={() => dispatch(resetOwnStyles(ids))}
      />
      <MenuDivider />
      <DuplicateItem ids={ids} env={env} />
      <DeleteItem label="Delete" ids={ids} env={env} />
      <AllOfKindItems kind="symbol" ids={ids} env={env} />
    </>
  );
}

/**
 * What symbols have besides their style. The shapes are drawn like the first
 * of them.
 */
export function SymbolFields({
  annos,
  state,
  dispatch,
  belowSize,
}: {
  annos: readonly SymbolAnnotation[];
  state: FigureState;
  dispatch: Dispatch<FigureAction>;
  belowSize?: ReactNode;
}): JSX.Element | null {
  const menu = useMenu();
  const mixedId = useId();
  const [first] = annos;
  if (first === undefined) return null;
  const look = symbolLook(state.globalStyle, first);
  const symbolId = commonValue(annos.map((a) => a.symbolId));
  const patch = (p: Partial<SymbolAnnotation>): void =>
    dispatch(
      bulkUpdateAnnos(
        annos.map(({ id }) => id),
        p,
      ),
    );
  return (
    <>
      <MenuFields>
        {annos.length > 1 && (
          // Always there, or the shapes would move when they are given one.
          <span className="field-label" style={{ display: "flex", gap: 8 }}>
            Symbol
            {symbolId === null && (
              <span id={mixedId} className="mixed-note">
                Mixed
              </span>
            )}
          </span>
        )}
        <SymbolGrid
          value={symbolId}
          {...(symbolId === null ? { "aria-describedby": mixedId } : {})}
          currentColor={look.color}
          currentStrokeWidthPx={look.strokeWidthPx}
          currentFillMode={look.fillMode}
          currentStrokeStyle={look.strokeStyle}
          onChange={(id) => menu.run(() => patch({ symbolId: id }))}
        />
      </MenuFields>
      <MenuStepper
        label="Size"
        value={commonValue(annos.map((a) => Math.round(a.sizePx)))}
        step={4}
        {...SYMBOL_SIZE_LIMITS}
        unit="px"
        onChange={(sizePx) => patch({ sizePx })}
      />
      {belowSize}
      <MenuStepper
        label="Rotation"
        value={commonValue(annos.map((a) => Math.round(a.rotationDeg)))}
        step={1}
        min={-360}
        max={720}
        unit="°"
        onChange={(rotationDeg) => patch({ rotationDeg })}
      />
    </>
  );
}
