import type { DefaultTextStyle } from "../../model/default-text-style";
import { TEXT_SIZE_LIMITS } from "../../model/annotations";
import { NumberField } from "./inputs/NumberField";
import { ColorField, TRANSPARENT_HEX } from "./inputs/ColorField";
import { SelectField } from "./inputs/SelectField";
import { BoldItalicButtons } from "./inputs/BoldItalicButtons";
import { FONT_SELECT_OPTIONS } from "./inputs/font-options";

/**
 * On the form of the Text tool. What is set there goes for the label being
 * typed too, so a press in it leaves the label's field open.
 */
export const LABEL_STYLE_ATTR = "data-label-style";

interface Props {
  value: DefaultTextStyle;
  onChange: (next: DefaultTextStyle) => void;
}

export function TextStylePickerPanel({ value, onChange }: Props): JSX.Element {
  function patch(p: Partial<DefaultTextStyle>): void {
    onChange({ ...value, ...p });
  }

  return (
    <div
      {...{ [LABEL_STYLE_ATTR]: "" }}
      style={{ display: "flex", flexDirection: "column", gap: 10 }}
      onMouseDown={(e) => {
        // Beside its controls, the caret stays in the label.
        const control = "input, select, button, textarea";
        if ((e.target as Element).closest(control) === null) e.preventDefault();
      }}
    >
      <SelectField
        label="Font"
        value={value.font}
        options={FONT_SELECT_OPTIONS}
        onChange={(font) => patch({ font })}
      />
      <NumberField
        label="Size (pt)"
        value={value.sizePt}
        {...TEXT_SIZE_LIMITS}
        onChange={(sizePt) => patch({ sizePt })}
      />
      <div className="field">
        <span className="field-label">Style</span>
        <BoldItalicButtons
          label="Text style"
          bold={value.bold}
          italic={value.italic}
          onChange={patch}
        />
      </div>
      <ColorField
        label="Color"
        value={value.color}
        onChange={(color) => patch({ color })}
      />
      <ColorField
        label="Background"
        value={value.bgColor ?? TRANSPARENT_HEX}
        onChange={(bgColor) => {
          const isTransparent = bgColor.toLowerCase() === "#ffffff00";
          if (isTransparent && value.bgColor === undefined) return;
          if (isTransparent) {
            const { bgColor: _drop, ...rest } = value;
            onChange(rest);
            return;
          }
          patch({ bgColor });
        }}
        allowAlpha
      />
      <label className="checkbox-row">
        <input
          type="checkbox"
          aria-label="Halo"
          checked={value.halo === true}
          onChange={(e) => patch({ halo: e.currentTarget.checked })}
        />
        Halo (outline for contrast)
      </label>
    </div>
  );
}
