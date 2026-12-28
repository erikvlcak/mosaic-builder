import { resetOwnStyles, setLetterText } from "../../model/figure-actions";
import { LETTER_PREFIX } from "../../model/own-style";
import { labelForPattern } from "../../render/letters";
import { TextField } from "../Properties/inputs/TextField";
import { AllOfKindItems } from "./AnnotationMenus";
import type { MenuEnv } from "./DocumentMenu";
import { MenuFields, MenuItem } from "./menu-items";
import { FIELDS_OF, OwnStyleFields, styledElements } from "./OwnStyleFields";

/** A panel letter's menu (one place for settings, design D8). */
export function LetterMenu({
  panelId,
  env,
}: {
  panelId: string;
  env: MenuEnv;
}): JSX.Element | null {
  const { state, dispatch } = env;
  const panel = state.panels.find((p) => p.id === panelId);
  if (panel === undefined) return null;
  const override = state.letterOverrides[panelId];
  const ids = [LETTER_PREFIX + panelId];
  return (
    <>
      <MenuFields>
        <TextField
          label="Text"
          value={override?.text ?? ""}
          placeholder={labelForPattern(
            panel.row,
            panel.col,
            state.cols,
            state.letterPattern,
          )}
          onChange={(text) => dispatch(setLetterText(panelId, text))}
        />
      </MenuFields>
      <OwnStyleFields
        elements={styledElements(state, ids)}
        fields={FIELDS_OF.letter}
        dispatch={dispatch}
      />
      <MenuItem
        label="Reset this letter"
        disabled={override?.style === undefined}
        onSelect={() => dispatch(resetOwnStyles(ids))}
      />
      <AllOfKindItems kind="letter" ids={ids} env={env} />
    </>
  );
}
