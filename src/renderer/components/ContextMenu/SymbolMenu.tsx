import {
  SYMBOL_SIZE_LIMITS,
  type SymbolAnnotation,
} from "../../model/annotations";
import { resetOwnStyles, updateAnnotation } from "../../model/figure-actions";
import { symbolLook } from "../../model/own-style";
import { SymbolGrid } from "../Properties/SymbolGrid";
import {
  DeleteItem,
  DuplicateItem,
  type AnnotationEnv,
} from "./AnnotationMenus";
import { useMenu } from "./ContextMenu";
import { MenuDivider, MenuFields, MenuItem, MenuStepper } from "./menu-items";
import { FIELDS_OF, OwnStyleFields, styledElements } from "./OwnStyleFields";

/** A symbol's menu (one place for settings, design D8). */
export function SymbolMenu({
  anno,
  env,
}: {
  anno: SymbolAnnotation;
  env: AnnotationEnv;
}): JSX.Element {
  const menu = useMenu();
  const { state, dispatch } = env;
  const ids = [anno.id];
  const look = symbolLook(state.globalStyle, anno);
  const patch = (p: Partial<SymbolAnnotation>): void =>
    dispatch(updateAnnotation(anno.id, p));
  return (
    <>
      <MenuFields>
        <SymbolGrid
          value={anno.symbolId}
          currentColor={look.color}
          currentStrokeWidthPx={look.strokeWidthPx}
          currentFillMode={look.fillMode}
          currentStrokeStyle={look.strokeStyle}
          onChange={(symbolId) => menu.run(() => patch({ symbolId }))}
        />
      </MenuFields>
      <MenuStepper
        label="Size"
        value={Math.round(anno.sizePx)}
        step={4}
        {...SYMBOL_SIZE_LIMITS}
        unit="px"
        onChange={(sizePx) => patch({ sizePx })}
      />
      <MenuStepper
        label="Rotation"
        value={Math.round(anno.rotationDeg)}
        step={1}
        min={-360}
        max={720}
        unit="°"
        onChange={(rotationDeg) => patch({ rotationDeg })}
      />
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
      <MenuDivider />
      <MenuItem
        label="Settings for all symbols…"
        onSelect={() => env.onOpenSettings("symbols")}
      />
    </>
  );
}
