import { unplacePanel } from "../../model/figure-actions";
import { firstEmptyPanel } from "../../model/panels";
import type { MenuEnv } from "./DocumentMenu";
import { MenuItem } from "./menu-items";

/** An image in the tray (right-click menu, design D18). */
export function TrayMenu({
  imageId,
  env,
}: {
  imageId: string;
  env: MenuEnv;
}): JSX.Element {
  const { state, dispatch } = env;
  const panel = state.panels.find((p) => p.imageId === imageId);
  if (panel === undefined) {
    return (
      <>
        <MenuItem
          label="Place in first empty panel"
          disabled={firstEmptyPanel(state.panels) === undefined}
          onSelect={() => env.onPlaceIntoFirstEmpty(imageId)}
        />
        <MenuItem
          label="Remove from tray"
          danger
          onSelect={() => env.onRemoveImage(imageId)}
        />
      </>
    );
  }
  return (
    <>
      <MenuItem
        label="Show in figure"
        onSelect={() => env.onShowInFigure(imageId)}
      />
      <MenuItem
        label="Remove from panel"
        danger
        onSelect={() => dispatch(unplacePanel(panel.id))}
      />
    </>
  );
}
