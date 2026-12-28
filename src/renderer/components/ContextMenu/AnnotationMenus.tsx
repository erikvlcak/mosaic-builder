import type {
  Annotation,
  FillMode,
  SymbolAnnotation,
  TextAnnotation,
} from "../../model/annotations";
import { setOwnStyle, updateAnnotation } from "../../model/figure-actions";
import {
  symbolLook,
  textLook,
  type OwnSymbolStyle,
  type OwnTextStyle,
} from "../../model/own-style";
import { GLYPHS } from "../../platform/shortcuts";
import { canFillSymbol } from "../../symbols/library";
import { SYMBOL_SIZE_LIMITS, TEXT_SIZE_LIMITS } from "../../model/annotations";
import { BoldItalicButtons } from "../Properties/inputs/BoldItalicButtons";
import { ColorField } from "../Properties/inputs/ColorField";
import { TextField } from "../Properties/inputs/TextField";
import { commonColor } from "./common-values";
import { useMenu } from "./ContextMenu";
import type { MenuEnv } from "./DocumentMenu";
import {
  MenuButton,
  MenuCheck,
  MenuDivider,
  MenuFields,
  MenuItem,
  MenuRow,
  MenuStepper,
} from "./menu-items";

type Env = Pick<
  MenuEnv,
  | "state"
  | "dispatch"
  | "onDuplicate"
  | "onDeleteAnnotations"
  | "onOpenSettings"
>;

/** A label's menu (right-click menu, design D14). */
export function TextMenu({
  anno,
  env,
}: {
  anno: TextAnnotation;
  env: Env;
}): JSX.Element {
  const menu = useMenu();
  const look = textLook(env.state.globalStyle, anno);
  const setStyle = (p: OwnTextStyle): void =>
    env.dispatch(setOwnStyle([anno.id], p));
  return (
    <>
      <MenuFields>
        <TextField
          label="Text"
          value={anno.text}
          multiline
          onChange={(text) => env.dispatch(updateAnnotation(anno.id, { text }))}
        />
        <BoldItalicButtons
          label="Text style"
          bold={look.bold}
          italic={look.italic}
          onChange={(p) => menu.run(() => setStyle(p))}
        />
      </MenuFields>
      <MenuStepper
        label="Size"
        value={look.sizePt}
        step={1}
        {...TEXT_SIZE_LIMITS}
        unit="pt"
        onChange={(sizePt) => setStyle({ sizePt })}
      />
      <MenuFields>
        <ColorField
          label="Color"
          value={look.color}
          onChange={(color) => setStyle({ color })}
        />
      </MenuFields>
      <MenuCheck
        label="Halo"
        checked={look.halo}
        onChange={(halo) => setStyle({ halo })}
      />
      <MenuDivider />
      <DuplicateItem ids={[anno.id]} env={env} />
      <DeleteItem label="Delete" ids={[anno.id]} env={env} />
      <MenuDivider />
      <MenuItem
        label="Settings for all text…"
        onSelect={() => env.onOpenSettings("text")}
      />
    </>
  );
}

/** A symbol's menu (right-click menu, design D14). */
export function SymbolMenu({
  anno,
  env,
}: {
  anno: SymbolAnnotation;
  env: Env;
}): JSX.Element {
  const look = symbolLook(env.state.globalStyle, anno);
  const setStyle = (p: OwnSymbolStyle): void =>
    env.dispatch(setOwnStyle([anno.id], p));

  function fillButton(label: string, fillMode: FillMode): JSX.Element {
    return (
      <MenuButton
        label={label}
        pressed={look.fillMode === fillMode}
        onPress={() => setStyle({ fillMode })}
      />
    );
  }

  return (
    <>
      <MenuFields>
        <ColorField
          label="Color"
          value={look.color}
          onChange={(color) => setStyle({ color })}
        />
      </MenuFields>
      <MenuStepper
        label="Size"
        value={Math.round(anno.sizePx)}
        step={4}
        {...SYMBOL_SIZE_LIMITS}
        unit="px"
        onChange={(sizePx) =>
          env.dispatch(updateAnnotation(anno.id, { sizePx }))
        }
      />
      {canFillSymbol(anno.symbolId) && (
        <MenuRow>
          {fillButton("Outlined", "outlined")}
          {fillButton("Filled", "filled")}
        </MenuRow>
      )}
      <MenuCheck
        label="Halo"
        checked={look.halo}
        onChange={(halo) => setStyle({ halo })}
      />
      <MenuDivider />
      <DuplicateItem ids={[anno.id]} env={env} />
      <DeleteItem label="Delete" ids={[anno.id]} env={env} />
      <MenuDivider />
      <MenuItem
        label="Settings for all symbols…"
        onSelect={() => env.onOpenSettings("symbols")}
      />
    </>
  );
}

/**
 * The menu of several annotations (right-click menu, design D15). Scale bars
 * among them are only deleted: they belong to their image.
 */
export function SeveralMenu({
  annos,
  env,
}: {
  annos: readonly Annotation[];
  env: Env;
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
  env: Env;
}

function DuplicateItem({ ids, env }: CommandProps): JSX.Element {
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
