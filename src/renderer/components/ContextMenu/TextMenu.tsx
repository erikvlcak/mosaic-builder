import type { TextAnnotation } from "../../model/annotations";
import { updateAnnotation } from "../../model/figure-actions";
import { TextField } from "../Properties/inputs/TextField";
import {
  AllOfKindItems,
  DeleteItem,
  DuplicateItem,
  type AnnotationEnv,
} from "./AnnotationMenus";
import { MenuDivider, MenuFields } from "./menu-items";
import { OwnStyleItems } from "./OwnStyleItems";

/** A label's menu (one place for settings, design D8). */
export function TextMenu({
  anno,
  env,
}: {
  anno: TextAnnotation;
  env: AnnotationEnv;
}): JSX.Element {
  const { dispatch } = env;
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
      <OwnStyleItems kind="text" id={anno.id} env={env} />
      <MenuDivider />
      <DuplicateItem ids={ids} env={env} />
      <DeleteItem label="Delete" ids={ids} env={env} />
      <AllOfKindItems kind="text" ids={ids} env={env} />
    </>
  );
}
