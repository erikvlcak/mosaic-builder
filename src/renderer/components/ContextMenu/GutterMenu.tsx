import type { MenuEnv } from "./DocumentMenu";
import { MenuItem } from "./menu-items";

/**
 * The menu of the gutter and the outer margin. Fields in it would be a second
 * place for its settings (one place for settings, design D18).
 */
export function GutterMenu({
  env,
}: {
  env: Pick<MenuEnv, "onOpenSettings">;
}): JSX.Element {
  return (
    <MenuItem
      label="Gutter settings…"
      onSelect={() => env.onOpenSettings("gutter")}
    />
  );
}
