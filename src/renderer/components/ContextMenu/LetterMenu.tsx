import {
  resetOwnStyles,
  setLetterText,
  setOwnStyle,
} from "../../model/figure-actions";
import { LETTER_PREFIX, letterLook } from "../../model/own-style";
import { labelForPattern } from "../../render/letters";
import { ColorField } from "../Properties/inputs/ColorField";
import { TextField } from "../Properties/inputs/TextField";
import type { MenuEnv } from "./DocumentMenu";
import { MenuDivider, MenuFields, MenuItem } from "./menu-items";

/** A panel letter's menu (right-click menu, design D17). */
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
        <ColorField
          label="Color"
          value={letterLook(state.globalStyle, override).color}
          onChange={(color) => dispatch(setOwnStyle(ids, { color }))}
        />
      </MenuFields>
      <MenuItem
        label="Reset this letter"
        disabled={override?.style === undefined}
        onSelect={() => dispatch(resetOwnStyles(ids))}
      />
      <MenuDivider />
      <MenuItem
        label="Style for all letters…"
        onSelect={() => env.onOpenStyle("letters")}
      />
      <MenuItem label="Hide all letters" onSelect={env.onHideLetters} />
    </>
  );
}
