import type { Annotation } from "../../model/annotations";
import { setOwnStyle } from "../../model/figure-actions";
import { GLYPHS } from "../../platform/shortcuts";
import { ColorField } from "../Properties/inputs/ColorField";
import { commonColor } from "./common-values";
import type { MenuEnv } from "./DocumentMenu";
import { MenuDivider, MenuFields, MenuItem } from "./menu-items";

export type AnnotationEnv = Pick<
  MenuEnv,
  | "state"
  | "dispatch"
  | "onDuplicate"
  | "onDeleteAnnotations"
  | "onOpenSettings"
>;

/**
 * The menu of several annotations (right-click menu, design D15). Scale bars
 * among them are only deleted: they belong to their image.
 */
export function SeveralMenu({
  annos,
  env,
}: {
  annos: readonly Annotation[];
  env: AnnotationEnv;
}): JSX.Element {
  const ids = annos.map((a) => a.id);
  const labels = annos.filter((a) => a.kind !== "scalebar");
  return (
    <>
      {labels.length > 0 && (
        <>
          <MenuFields>
            <ColorField
              label="Color"
              value={commonColor(labels, env.state.globalStyle)}
              onChange={(color) =>
                env.dispatch(
                  setOwnStyle(
                    labels.map((a) => a.id),
                    { color },
                  ),
                )
              }
            />
          </MenuFields>
          <MenuDivider />
          <DuplicateItem ids={ids} env={env} />
        </>
      )}
      <DeleteItem label="Delete all" ids={ids} env={env} />
    </>
  );
}

interface CommandProps {
  ids: readonly string[];
  env: AnnotationEnv;
}

export function DuplicateItem({ ids, env }: CommandProps): JSX.Element {
  return <MenuItem label="Duplicate" onSelect={() => env.onDuplicate(ids)} />;
}

export function DeleteItem({
  label,
  ids,
  env,
}: CommandProps & { label: string }): JSX.Element {
  return (
    <MenuItem
      label={label}
      shortcut={GLYPHS.del}
      danger
      onSelect={() => env.onDeleteAnnotations(ids)}
    />
  );
}
