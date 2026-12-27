import type { Dispatch, Ref } from "react";
import { TEXT_SIZE_LIMITS, type TextAnnotation } from "../../model/annotations";
import type { FigureAction } from "../../model/figure-actions";
import { updateAnnotation, removeAnnotation } from "../../model/figure-actions";
import type { FieldCommit } from "../../hooks/useFieldCommit";
import { TextField, type LabelTextField } from "./inputs/TextField";
import { NumberField } from "./inputs/NumberField";
import { ColorField, TRANSPARENT_HEX } from "./inputs/ColorField";
import { SelectField } from "./inputs/SelectField";
import { BoldItalicButtons } from "./inputs/BoldItalicButtons";
import { FONT_SELECT_OPTIONS } from "./inputs/font-options";

interface Props {
  anno: TextAnnotation;
  dispatch: Dispatch<FigureAction>;
  commit: FieldCommit;
  textRef?: Ref<LabelTextField> | undefined;
}

export function TextAnnoForm({
  anno,
  dispatch,
  commit,
  textRef,
}: Props): JSX.Element {
  function patch(p: Partial<TextAnnotation>, immediate = false): void {
    dispatch(updateAnnotation(anno.id, p));
    commit.markDirty();
    if (immediate) commit.flush();
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <TextField
        label="Text"
        value={anno.text}
        multiline
        inputRef={textRef}
        onChange={(text) => patch({ text })}
        onBlur={commit.flush}
      />
      <SelectField
        label="Font"
        value={anno.font}
        options={FONT_SELECT_OPTIONS}
        onChange={(font) => patch({ font }, true)}
      />
      <NumberField
        label="Size (pt)"
        value={anno.sizePt}
        {...TEXT_SIZE_LIMITS}
        onChange={(sizePt) => patch({ sizePt })}
        onBlur={commit.flush}
      />
      <div className="field">
        <span className="field-label">Style</span>
        <BoldItalicButtons
          label="Text style"
          bold={anno.bold}
          italic={anno.italic}
          onChange={(p) => patch(p, true)}
        />
      </div>
      <ColorField
        label="Color"
        value={anno.color}
        onChange={(color) => patch({ color })}
        onBlur={commit.flush}
      />
      <ColorField
        label="Background"
        value={anno.bgColor ?? TRANSPARENT_HEX}
        onChange={(bgColor) => {
          const isTransparent = bgColor.toLowerCase() === "#ffffff00";
          if (isTransparent && anno.bgColor === undefined) {
            return;
          }
          if (isTransparent) {
            // EOPT prevents { bgColor: undefined } from typing as
            // Partial<TextAnnotation>; cast at the dispatch boundary
            // since the reducer just spreads the patch.
            const p = {
              bgColor: undefined,
            } as unknown as Partial<TextAnnotation>;
            patch(p, true);
            return;
          }
          patch({ bgColor });
        }}
        onBlur={commit.flush}
        allowAlpha
      />
      <label className="checkbox-row">
        <input
          type="checkbox"
          aria-label="Halo"
          checked={anno.halo === true}
          onChange={(e) => patch({ halo: e.currentTarget.checked }, true)}
        />
        Halo (outline for contrast)
      </label>
      <button
        type="button"
        className="btn btn-danger"
        onClick={() => {
          dispatch(removeAnnotation(anno.id));
          commit.flush();
        }}
        style={{ marginTop: 4 }}
      >
        Delete annotation
      </button>
    </div>
  );
}
