import type { SettingsSectionId } from "../../hooks/useFigureSettings";
import type { StyledKind } from "../../model/own-style";
import { GLYPHS } from "../../platform/shortcuts";
import type { MenuEnv } from "./DocumentMenu";
import { MenuDivider, MenuItem } from "./menu-items";

/*
 * The commands that the windows of letters, text, symbols and scale bars share
 * (right-click menu, design D15; one place for settings, design D4 and D6).
 */

export type AnnotationEnv = Pick<
  MenuEnv,
  | "state"
  | "dispatch"
  | "onDuplicate"
  | "onDeleteAnnotations"
  | "shownIds"
  | "onSelectAll"
  | "onOpenSettings"
>;

interface CommandProps {
  ids: readonly string[];
  env: AnnotationEnv;
  disabled?: boolean;
}

export function DuplicateItem({
  ids,
  env,
  disabled = false,
}: CommandProps): JSX.Element {
  return (
    <MenuItem
      label="Duplicate"
      disabled={disabled}
      onSelect={() => env.onDuplicate(ids)}
    />
  );
}

export function DeleteItem({
  label,
  ids,
  env,
  disabled = false,
}: CommandProps & { label: string }): JSX.Element {
  return (
    <MenuItem
      label={label}
      shortcut={GLYPHS.del}
      danger
      disabled={disabled}
      onSelect={() => env.onDeleteAnnotations(ids)}
    />
  );
}

const ALL_OF: Record<StyledKind, [name: string, section: SettingsSectionId]> = {
  letter: ["letters", "letters"],
  text: ["text", "text"],
  symbol: ["symbols", "symbols"],
  scalebar: ["scale bars", "scalebars"],
};

/** What is about all of a kind, at the end of each window for that kind. */
export function AllOfKindItems({
  kind,
  ids,
  env,
}: {
  kind: StyledKind;
  /** What the window is about. */
  ids: readonly string[];
  env: Pick<AnnotationEnv, "shownIds" | "onSelectAll" | "onOpenSettings">;
}): JSX.Element {
  const [name, section] = ALL_OF[kind];
  return (
    <>
      <MenuDivider />
      <MenuItem
        label={`Select all ${name}`}
        disabled={env.shownIds(kind).every((id) => ids.includes(id))}
        onSelect={() => env.onSelectAll(kind)}
      />
      <MenuItem
        label={`Settings for all ${name}…`}
        onSelect={() => env.onOpenSettings(section)}
      />
    </>
  );
}
