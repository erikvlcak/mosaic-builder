import type { Dispatch, RefObject, SetStateAction } from "react";
import { isUserAnno, type HitFigure } from "../../interaction/figure-hit";
import type { DefaultSymbolStyle } from "../../model/default-symbol-style";
import {
  addAnnotation,
  addAnnotations,
  setLettersEnabled,
  type FigureAction,
} from "../../model/figure-actions";
import type { FigureState } from "../../model/figure-state";
import type { PanelInteraction } from "../../model/panel-interaction";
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
  setPanelInteraction: Dispatch<SetStateAction<PanelInteraction>>;
  selectAnnotations: (ids: ReadonlySet<string>) => void;
  clearCells: () => void;
  addScaleBar: (panelId: string) => void;
  /** Calibrates the image, then adds the scale bar to the panel. */
  calibrateForScaleBar: (imageId: string, panelId: string) => void;
}

/**
 * The commands that only the right-click menu has. What it shares with the
 * toolbar, the sidebar and the shortcuts is in `DocumentView`.
 */
export function menuCommands({
  state,
  dispatch,
  hit,
  symbolStyle,
  wrapperRef,
  setPanelInteraction,
  selectAnnotations,
  clearCells,
  addScaleBar,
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
      if (hit.imagesById.get(imageId)?.calibration === undefined) {
        calibrateForScaleBar(imageId, panelId);
      } else {
        addScaleBar(panelId);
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
    onShowInFigure: (imageId) => {
      const panel = state.panels.find((p) => p.imageId === imageId);
      if (panel === undefined) return;
      // The image being framed stays in Frame mode, as when it is clicked.
      setPanelInteraction((pi) =>
        pi?.panelId === panel.id ? pi : { mode: "selected", panelId: panel.id },
      );
      selectAnnotations(emptySelection());
      clearCells();
      // Inside this document: panel ids repeat across tabs.
      wrapperRef.current
        ?.querySelector(`[data-panel-id="${panel.id}"]`)
        ?.scrollIntoView({ block: "center", inline: "center" });
    },
  };
}
