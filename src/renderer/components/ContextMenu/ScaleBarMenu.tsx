import type { ScaleBarAnnotation } from "../../model/annotations";
import { resetOwnStyles, updateAnnotation } from "../../model/figure-actions";
import { withUnit } from "../../render/scalebar";
import { unitsFor } from "../Annotations/length-units";
import { NumberField } from "../Properties/inputs/NumberField";
import { SelectField } from "../Properties/inputs/SelectField";
import { DeleteItem } from "./AnnotationMenus";
import { useMenu } from "./ContextMenu";
import type { MenuEnv } from "./DocumentMenu";
import { MenuDivider, MenuFields, MenuItem } from "./menu-items";
import { FIELDS_OF, OwnStyleFields, styledElements } from "./OwnStyleFields";

/** A scale bar's menu (one place for settings, design D8). */
export function ScaleBarMenu({
  anno,
  env,
}: {
  anno: ScaleBarAnnotation;
  env: MenuEnv;
}): JSX.Element {
  const menu = useMenu();
  const { state, dispatch } = env;
  const patch = (p: Partial<ScaleBarAnnotation>): void =>
    dispatch(updateAnnotation(anno.id, p));
  const ids = [anno.id];
  const imageId = state.panels.find((p) => p.id === anno.panelId)?.imageId;
  const image = state.pool.find((item) => item.id === imageId);
  return (
    <>
      <MenuFields>
        <NumberField
          label="Length"
          value={anno.lengthValue}
          min={0.001}
          step={1}
          onChange={(lengthValue) => patch({ lengthValue })}
        />
        <SelectField
          label="Unit"
          value={anno.lengthUnit}
          options={unitsFor(image, anno.lengthUnit)}
          onChange={(lengthUnit) =>
            menu.run(() => patch(withUnit(anno, lengthUnit)))
          }
        />
      </MenuFields>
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
      <MenuDivider />
      <MenuItem
        label="Settings for all scale bars…"
        onSelect={() => env.onOpenSettings("scalebars")}
      />
    </>
  );
}
