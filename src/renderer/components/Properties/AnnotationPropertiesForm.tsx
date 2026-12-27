import type { Dispatch, Ref } from "react";
import type { Annotation } from "../../model/annotations";
import type { FigureAction } from "../../model/figure-actions";
import type { FieldCommit } from "../../hooks/useFieldCommit";
import { TextAnnoForm } from "./TextAnnoForm";
import { SymbolAnnoForm } from "./SymbolAnnoForm";
import type { ImagePoolItem } from "../../model/pool";
import type { LabelTextField } from "./inputs/TextField";
import { ScalebarAnnoForm } from "./ScalebarAnnoForm";

interface Props {
  anno: Annotation;
  dispatch: Dispatch<FigureAction>;
  commit: FieldCommit;
  /** The image of the panel that the annotation is on. */
  image: ImagePoolItem | undefined;
  textRef?: Ref<LabelTextField> | undefined;
}

export function AnnotationPropertiesForm({
  anno,
  dispatch,
  commit,
  image,
  textRef,
}: Props): JSX.Element {
  switch (anno.kind) {
    case "text":
      return (
        <TextAnnoForm
          anno={anno}
          dispatch={dispatch}
          commit={commit}
          textRef={textRef}
        />
      );
    case "symbol":
      return <SymbolAnnoForm anno={anno} dispatch={dispatch} commit={commit} />;
    case "scalebar":
      return (
        <ScalebarAnnoForm
          anno={anno}
          image={image}
          dispatch={dispatch}
          commit={commit}
        />
      );
  }
}
