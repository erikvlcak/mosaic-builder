import type { Dispatch } from "react";
import type { ScaleBarAnnotation } from "../../model/annotations";
import {
  bulkUpdateAnnos,
  resetOwnStyles,
  updateAnnotation,
  type FigureAction,
} from "../../model/figure-actions";
import type { FigureState } from "../../model/figure-state";
import { withUnit } from "../../render/scalebar";
import { LENGTH_UNITS, unitsFor } from "../Annotations/length-units";
import { NumberField } from "../Properties/inputs/NumberField";
import { SelectField } from "../Properties/inputs/SelectField";
import { AllOfKindItems, DeleteItem } from "./AnnotationMenus";
import { useMenu } from "./ContextMenu";
import type { MenuEnv } from "./DocumentMenu";
import { MenuDivider, MenuFields, MenuItem } from "./menu-items";
import {
  commonValue,
  FIELDS_OF,
  OwnStyleFields,
  styledElements,
} from "./OwnStyleFields";

/** A scale bar's menu (one place for settings, design D8). */
export function ScaleBarMenu({
  anno,
  env,
}: {
  anno: ScaleBarAnnotation;
  env: MenuEnv;
}): JSX.Element {
  const { state, dispatch } = env;
  const ids = [anno.id];
  const imageId = state.panels.find((p) => p.id === anno.panelId)?.imageId;
  return (
    <>
      <LengthFields annos={[anno]} state={state} dispatch={dispatch} />
      <OwnStyleFields
        elements={styledElements(state, ids)}
        fields={FIELDS_OF.scalebar}
        dispatch={dispatch}
      />
      <MenuItem
        label="Reset this scale bar"
        disabled={anno.style === undefined}
        onSelect={() => dispatch(resetOwnStyles(ids))}
      />
      <MenuDivider />
      <MenuItem
        label="Recalibrate…"
        disabled={imageId === undefined || !env.hasPicture(imageId)}
        onSelect={() => {
          if (imageId !== undefined) env.onCalibrate(imageId);
        }}
      />
      <DeleteItem label="Delete" ids={ids} env={env} />
      <AllOfKindItems kind="scalebar" ids={ids} env={env} />
    </>
  );
}

/** What scale bars have besides their style. */
export function LengthFields({
  annos,
  state,
  dispatch,
}: {
  annos: readonly ScaleBarAnnotation[];
  state: FigureState;
  dispatch: Dispatch<FigureAction>;
}): JSX.Element {
  const menu = useMenu();
  const unitsOf = (anno: ScaleBarAnnotation) => {
    const imageId = state.panels.find((p) => p.id === anno.panelId)?.imageId;
    const image = state.pool.find((item) => item.id === imageId);
    return unitsFor(image, anno.lengthUnit);
  };
  return (
    <MenuFields>
      <NumberField
        label="Length"
        value={commonValue(annos.map((a) => a.lengthValue))}
        placeholder="Mixed"
        min={0.001}
        step={1}
        onChange={(lengthValue) =>
          dispatch(
            bulkUpdateAnnos(
              annos.map(({ id }) => id),
              { lengthValue },
            ),
          )
        }
      />
      <SelectField
        label="Unit"
        value={commonValue(annos.map((a) => a.lengthUnit))}
        // Only what all of them can have.
        options={LENGTH_UNITS.filter((unit) =>
          annos.every((a) => unitsOf(a).includes(unit)),
        )}
        onChange={(lengthUnit) =>
          menu.run(() => {
            // Each keeps its own length, as a number of the new unit.
            for (const a of annos) {
              dispatch(updateAnnotation(a.id, withUnit(a, lengthUnit)));
            }
          })
        }
      />
    </MenuFields>
  );
}
