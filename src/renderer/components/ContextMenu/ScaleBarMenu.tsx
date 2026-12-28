import type { ScaleBarAnnotation } from "../../model/annotations";
import { setOwnStyle, updateAnnotation } from "../../model/figure-actions";
import { scaleBarLook } from "../../model/own-style";
import { withUnit } from "../../render/scalebar";
import { unitsFor } from "../Annotations/length-units";
import { CornerField } from "../Properties/inputs/CornerField";
import { NumberField } from "../Properties/inputs/NumberField";
import { SelectField } from "../Properties/inputs/SelectField";
import { DeleteItem } from "./AnnotationMenus";
import { useMenu } from "./ContextMenu";
import type { MenuEnv } from "./DocumentMenu";
import { MenuDivider, MenuFields, MenuItem } from "./menu-items";

/** A scale bar's menu (right-click menu, design D16). */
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
  const { corner } = scaleBarLook(state.globalStyle, anno);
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
        <CornerField
          label="Corner"
          value={corner}
          onChange={(chosen) => {
            // The bar may only follow the figure's corner. Giving it that one
            // as its own would be an undo step that shows nothing.
            if (chosen === corner) return;
            menu.run(() =>
              dispatch(setOwnStyle([anno.id], { corner: chosen })),
            );
          }}
        />
      </MenuFields>
      <MenuDivider />
      <MenuItem
        label="Recalibrate…"
        disabled={imageId === undefined || !env.hasPicture(imageId)}
        onSelect={() => {
          if (imageId !== undefined) env.onCalibrate(imageId);
        }}
      />
      <DeleteItem label="Delete" ids={[anno.id]} env={env} />
      <MenuDivider />
      <MenuItem
        label="Settings for all scale bars…"
        onSelect={() => env.onOpenSettings("scalebars")}
      />
    </>
  );
}
