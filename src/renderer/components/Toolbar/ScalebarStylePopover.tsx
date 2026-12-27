import type { Dispatch } from "react";
import type { FigureAction } from "../../model/figure-actions";
import {
  setGlobalStyle,
  setScalebarCornerAll,
} from "../../model/figure-actions";
import type {
  Corner,
  GlobalAnnoStyle,
  ScaleBarStyle,
} from "../../model/global-style";
import type { FieldCommit } from "../../hooks/useFieldCommit";
import { NumberField } from "../Properties/inputs/NumberField";
import { ColorField } from "../Properties/inputs/ColorField";
import { CornerField } from "../Properties/inputs/CornerField";
import { SelectField } from "../Properties/inputs/SelectField";
import { FONT_SELECT_OPTIONS } from "../Properties/inputs/font-options";

interface Props {
  globalStyle: GlobalAnnoStyle;
  dispatch: Dispatch<FigureAction>;
  commit: FieldCommit;
  /**
   * Called after "Corner (all bars)" moves the placed bars, so the Scale
   * tool's picker (session state outside FigureState) follows and the next
   * bar lands in the same corner.
   */
  onCornerAll: (corner: Corner) => void;
}

/**
 * Body of STYLE ▸ Scale bar: every figure-wide `ScaleBarStyle` field (design
 * D6). One Color control writes both the bar and its label.
 */
export function ScalebarStylePopover({
  globalStyle,
  dispatch,
  commit,
  onCornerAll,
}: Props): JSX.Element {
  const bar = globalStyle.scalebar;

  function patch(p: Partial<ScaleBarStyle>, immediate = false): void {
    dispatch(setGlobalStyle({ ...globalStyle, scalebar: { ...bar, ...p } }));
    commit.markDirty();
    if (immediate) commit.flush();
  }

  return (
    <>
      <span className="popover-title">Scale bar</span>
      <SelectField
        label="Font"
        value={bar.font}
        options={FONT_SELECT_OPTIONS}
        onChange={(font) => patch({ font }, true)}
      />
      <NumberField
        label="Label size (pt)"
        value={bar.sizePt}
        min={4}
        max={48}
        onChange={(sizePt) => patch({ sizePt })}
        onBlur={commit.flush}
      />
      <NumberField
        label="Thickness (px)"
        value={bar.thicknessPx}
        min={1}
        max={32}
        onChange={(thicknessPx) => patch({ thicknessPx })}
        onBlur={commit.flush}
      />
      <ColorField
        label="Color"
        value={bar.barColor}
        onChange={(barColor) => patch({ barColor, color: barColor })}
        onBlur={commit.flush}
      />
      <label className="checkbox-row">
        <input
          type="checkbox"
          aria-label="Halo"
          checked={bar.halo === true}
          onChange={(e) => patch({ halo: e.currentTarget.checked }, true)}
        />
        Halo (outline for contrast)
      </label>
      <CornerField
        label="Corner (all bars)"
        value={bar.corner}
        onChange={(corner) => {
          dispatch(setScalebarCornerAll(corner));
          commit.flush();
          onCornerAll(corner);
        }}
      />
      <NumberField
        label="Padding (px)"
        value={bar.paddingPx}
        min={0}
        max={48}
        onChange={(paddingPx) => patch({ paddingPx })}
        onBlur={commit.flush}
      />
      <label className="checkbox-row">
        <input
          type="checkbox"
          checked={bar.showLabel}
          onChange={(e) => patch({ showLabel: e.currentTarget.checked }, true)}
        />
        Show label
      </label>
    </>
  );
}
