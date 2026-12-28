import type { TextAnnotation } from "../../model/annotations";
import { resetOwnStyles, updateAnnotation } from "../../model/figure-actions";
import { TextField } from "../Properties/inputs/TextField";
import {
  DeleteItem,
  DuplicateItem,
  type AnnotationEnv,
} from "./AnnotationMenus";
import { MenuDivider, MenuFields, MenuItem } from "./menu-items";
import { FIELDS_OF, OwnStyleFields, styledElements } from "./OwnStyleFields";

/** A label's menu (one place for settings, design D8). */
export function TextMenu({
  anno,
  env,
}: {
  anno: TextAnnotation;
  env: AnnotationEnv;
}): JSX.Element {
  const { state, dispatch } = env;
  const ids = [anno.id];
  return (
    <>
      <MenuFields>
        <TextField
          label="Text"
          value={anno.text}
          multiline
          onChange={(text) => dispatch(updateAnnotation(anno.id, { text }))}
        />
      </MenuFields>
      <OwnStyleFields
        elements={styledElements(state, ids)}
        fields={FIELDS_OF.text}
        dispatch={dispatch}
      />
      <MenuItem
        label="Reset this text"
        disabled={anno.style === undefined}
        onSelect={() => dispatch(resetOwnStyles(ids))}
      />
      <MenuDivider />
      <DuplicateItem ids={ids} env={env} />
      <DeleteItem label="Delete" ids={ids} env={env} />
      <MenuDivider />
      <MenuItem
        label="Settings for all text…"
        onSelect={() => env.onOpenSettings("text")}
      />
    </>
  );
}
