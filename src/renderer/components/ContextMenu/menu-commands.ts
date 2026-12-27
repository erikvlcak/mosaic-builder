import type { Dispatch, RefObject, SetStateAction } from "react";
import { isUserAnno, type HitFigure } from "../../interaction/figure-hit";
import type { BarLength } from "../../model/annotations";
import type { DefaultSymbolStyle } from "../../model/default-symbol-style";
import {
  addAnnotation,
  addAnnotations,
  canMeasure,
  setLettersEnabled,
  type FigureAction,
} from "../../model/figure-actions";
import type { FigureState } from "../../model/figure-state";
import type { PanelInteraction } from "../../model/panel-interaction";
import { panelsShowing } from "../../model/used-files";
import { emptySelection, setSelection } from "../../state/anno-selection";
import { duplicateAnnotations, newSymbol } from "../Annotations/new-annotation";
import type { MenuEnv } from "./DocumentMenu";

interface Args {
  state: FigureState;
  dispatch: Dispatch<FigureAction>;
  hit: HitFigure;
  symbolStyle: DefaultSymbolStyle;
  /** The canvas box of this document. */
  wrapperRef: RefObject<HTMLElement>;
  /** The panel that is selected or framed. */
  focusedPanelId: string | null;
  setPanelInteraction: Dispatch<SetStateAction<PanelInteraction>>;
  selectAnnotations: (ids: ReadonlySet<string>) => void;
  /** Of the panels to merge, and of the left panel. */
  clearCellsAndFiles: () => void;
  addScaleBar: (panelId: string) => void;
  /** The Scale tool's unit, which the next bar gets. */
  scaleBarUnit: BarLength["lengthUnit"];
  /** Calibrates the image, then adds the scale bar to the panel. */
  calibrateForScaleBar: (imageId: string, panelId: string) => void;
}

/**
 * The commands that only the right-click menu has. What it shares with the
 * toolbar, the side panels and the shortcuts is in `DocumentView`.
 */
export function menuCommands({
  state,
  dispatch,
  hit,
  symbolStyle,
  wrapperRef,
  focusedPanelId,
  setPanelInteraction,
  selectAnnotations,
  clearCellsAndFiles,
  addScaleBar,
  scaleBarUnit,
  calibrateForScaleBar,
}: Args): Pick<
  MenuEnv,
  | "onAddSymbol"
  | "onAddScaleBar"
  | "onDuplicate"
  | "onHideLetters"
  | "onShowInFigure"
> {
  return {
    onAddSymbol: (fx, fy) =>
      dispatch(addAnnotation(newSymbol(fx, fy, symbolStyle, hit))),

    onAddScaleBar: (panelId) => {
      const imageId = state.panels.find((p) => p.id === panelId)?.imageId;
      if (imageId === undefined) return;
      const image = hit.imagesById.get(imageId);
      if (image !== undefined && canMeasure(image, scaleBarUnit)) {
        addScaleBar(panelId);
      } else {
        calibrateForScaleBar(imageId, panelId);
      }
    },

    onDuplicate: (ids) => {
      // The figure leaves out what is on a hidden panel.
      const visible = hit.figure.annotations
        .filter(isUserAnno)
        .filter((a) => ids.includes(a.id));
      const copies = duplicateAnnotations(visible, hit);
      dispatch(addAnnotations(copies));
      selectAnnotations(setSelection(copies.map((a) => a.id)));
    },

    onHideLetters: () => {
      dispatch(setLettersEnabled(false));
      selectAnnotations(emptySelection());
    },

    // Selecting alone never scrolls (right-click menu, design D18).
    onShowInFigure: (files) => {
      const ids = new Set(files.flatMap((file) => panelsShowing(state, file)));
      const showing = state.panels.map((p) => p.id).filter((id) => ids.has(id));
      const at = showing.findIndex((id) => id === focusedPanelId);
      const panelId = showing[(at + 1) % showing.length];
      if (panelId === undefined) return;
      setPanelInteraction({ mode: "selected", panelId });
      selectAnnotations(emptySelection());
      clearCellsAndFiles();
      // Inside this document: panel ids repeat across tabs.
      wrapperRef.current
        ?.querySelector(`[data-panel-id="${panelId}"]`)
        ?.scrollIntoView({ block: "center", inline: "center" });
    },
  };
}
