import { setLetterOverride } from "../../model/figure-actions";
import { labelForPattern } from "../../render/letters";
import { withLetterStyle, withLetterText } from "../Properties/LetterAnnoForm";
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
          onChange={(text) =>
            dispatch(setLetterOverride(panelId, withLetterText(override, text)))
          }
        />
        <ColorField
          label="Color"
          value={override?.style?.color ?? state.globalStyle.letters.color}
          onChange={(color) =>
            dispatch(
              setLetterOverride(panelId, withLetterStyle(override, { color })),
            )
          }
        />
      </MenuFields>
      <MenuItem
        label="Reset this letter"
        disabled={override === undefined}
        onSelect={() => dispatch(setLetterOverride(panelId, null))}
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
