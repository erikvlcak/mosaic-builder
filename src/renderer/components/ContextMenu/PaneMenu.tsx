import { GLYPHS } from "../../platform/shortcuts";
import type { MenuEnv } from "./DocumentMenu";
import { MenuDivider, MenuItem } from "./menu-items";

/** Around the figure (right-click menu, design D20). */
export function PaneMenu({
  zoom,
  onAddImages,
}: Pick<MenuEnv, "zoom" | "onAddImages">): JSX.Element {
  const { mod, plus, minus, chord } = GLYPHS;
  return (
    <>
      <MenuItem label="Fit" shortcut={chord(mod, "0")} onSelect={zoom.fit} />
      <MenuItem
        label="100%"
        shortcut={chord(mod, "1")}
        onSelect={zoom.actualSize}
      />
      <MenuItem
        label="Zoom in"
        shortcut={chord(mod, plus)}
        onSelect={zoom.zoomIn}
      />
      <MenuItem
        label="Zoom out"
        shortcut={chord(mod, minus)}
        onSelect={zoom.zoomOut}
      />
      <MenuDivider />
      <MenuItem label="Add images…" onSelect={onAddImages} />
    </>
  );
}
