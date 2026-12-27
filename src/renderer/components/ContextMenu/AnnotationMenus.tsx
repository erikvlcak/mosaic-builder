import type {
  Annotation,
  FillMode,
  SymbolAnnotation,
  TextAnnotation,
} from "../../model/annotations";
import { bulkUpdateAnnos, updateAnnotation } from "../../model/figure-actions";
import { GLYPHS } from "../../platform/shortcuts";
import { canFillSymbol } from "../../symbols/library";
import { SYMBOL_SIZE_LIMITS, TEXT_SIZE_LIMITS } from "../../model/annotations";
import { commonColor } from "../Properties/MultiAnnoForm";
import { BoldItalicButtons } from "../Properties/inputs/BoldItalicButtons";
import { ColorField } from "../Properties/inputs/ColorField";
import { TextField } from "../Properties/inputs/TextField";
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

type Env = Pick<MenuEnv, "dispatch" | "onDuplicate" | "onDeleteAnnotations">;

/** A label's menu (right-click menu, design D14). */
export function TextMenu({
  anno,
  env,
}: {
  anno: TextAnnotation;
  env: Env;
}): JSX.Element {
  const menu = useMenu();
  const patch = (p: Partial<TextAnnotation>): void =>
    env.dispatch(updateAnnotation(anno.id, p));
  return (
    <>
      <MenuFields>
        <TextField
          label="Text"
          value={anno.text}
          multiline
          onChange={(text) => patch({ text })}
        />
        <BoldItalicButtons
          label="Text style"
          bold={anno.bold}
          italic={anno.italic}
          onChange={(p) => menu.run(() => patch(p))}
        />
      </MenuFields>
      <MenuStepper
        label="Size"
        value={anno.sizePt}
        step={1}
        {...TEXT_SIZE_LIMITS}
        unit="pt"
        onChange={(sizePt) => patch({ sizePt })}
      />
      <MenuFields>
        <ColorField
          label="Color"
          value={anno.color}
          onChange={(color) => patch({ color })}
        />
      </MenuFields>
      <MenuCheck
        label="Halo"
        checked={anno.halo === true}
        onChange={(halo) => patch({ halo })}
      />
      <MenuDivider />
      <DuplicateItem ids={[anno.id]} env={env} />
      <DeleteItem label="Delete" ids={[anno.id]} env={env} />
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
  const patch = (p: Partial<SymbolAnnotation>): void =>
    env.dispatch(updateAnnotation(anno.id, p));

  function fillButton(label: string, fillMode: FillMode): JSX.Element {
    return (
      <MenuButton
        label={label}
        pressed={anno.fillMode === fillMode}
        onPress={() => patch({ fillMode })}
      />
    );
  }

  return (
    <>
      <MenuFields>
        <ColorField
          label="Color"
          value={anno.color}
          onChange={(color) => patch({ color })}
        />
      </MenuFields>
      <MenuStepper
        label="Size"
        value={Math.round(anno.sizePx)}
        step={4}
        {...SYMBOL_SIZE_LIMITS}
        unit="px"
        onChange={(sizePx) => patch({ sizePx })}
      />
      {canFillSymbol(anno.symbolId) && (
        <MenuRow>
          {fillButton("Outlined", "outlined")}
          {fillButton("Filled", "filled")}
        </MenuRow>
      )}
      <MenuCheck
        label="Halo"
        checked={anno.halo === true}
        onChange={(halo) => patch({ halo })}
      />
      <MenuDivider />
      <DuplicateItem ids={[anno.id]} env={env} />
      <DeleteItem label="Delete" ids={[anno.id]} env={env} />
    </>
  );
}

/**
 * The menu of several annotations (right-click menu, design D15). Scale bars
 * among them are only deleted: their color is the figure's, and they belong
 * to their image.
 */
export function SeveralMenu({
  annos,
  env,
}: {
  annos: readonly Annotation[];
  env: Env;
}): JSX.Element {
  const ids = annos.map((a) => a.id);
  const own = annos.filter((a) => a.kind !== "scalebar");
  return (
    <>
      {own.length > 0 && (
        <>
          <MenuFields>
            <ColorField
              label="Color"
              value={commonColor(own)}
              onChange={(color) =>
                env.dispatch(bulkUpdateAnnos(ids, { color }))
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
