import {
  resetToUniformGridAction,
  setGutterColor,
  setGutterPx,
  setOuterGutter,
} from "../../model/figure-actions";
import { hasEqualTracks } from "../../model/grid-layout";
import { ColorField } from "../Properties/inputs/ColorField";
import type { MenuEnv } from "./DocumentMenu";
import {
  MenuCheck,
  MenuDivider,
  MenuFields,
  MenuItem,
  MenuStepper,
} from "./menu-items";

/** The menu of the gutter and the outer margin (right-click menu, design D13). */
export function GutterMenu({
  env: { state, dispatch },
}: {
  env: Pick<MenuEnv, "state" | "dispatch">;
}): JSX.Element {
  return (
    <>
      <MenuStepper
        label="Gutter width"
        value={state.gutterPx}
        step={1}
        min={0}
        max={40}
        unit="px"
        onChange={(px) => dispatch(setGutterPx(px))}
      />
      <MenuFields>
        <ColorField
          label="Gutter color"
          value={state.gutterColor}
          onChange={(color) => dispatch(setGutterColor(color.toUpperCase()))}
        />
      </MenuFields>
      <MenuCheck
        label="Outer gutter"
        checked={state.outerGutter}
        onChange={(outerGutter) => dispatch(setOuterGutter(outerGutter))}
      />
      <MenuDivider />
      <MenuItem
        label="Make rows and columns equal"
        disabled={hasEqualTracks(state.layout)}
        onSelect={() => dispatch(resetToUniformGridAction())}
      />
    </>
  );
}
