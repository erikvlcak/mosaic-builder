import { useEffect, useMemo, useState } from "react";
import type { PreviewSource, PreviewStore } from "../image/preview-store";
import { figureReducer, placeImages } from "../model/figure-actions";
import type { FigureState } from "../model/figure-state";
import type { ImagePoolItem } from "../model/pool";
import { usePreview } from "./usePreview";

const PREVIEW_ID = "drop-preview";

/**
 * The figure as it would be with `file` dropped on the panel, and the pictures
 * to draw it with. The file isn't in the project yet, so its large preview
 * stands in. Null while there is nothing to show.
 */
export function useDropPreview({
  previews,
  file,
  panelId,
  state,
  pictures,
}: {
  previews: PreviewStore;
  /** The file that is dragged now. */
  file: PreviewSource | null;
  panelId: string | null;
  state: FigureState;
  pictures: Map<string, ImageBitmap>;
}): { state: FigureState; pictures: Map<string, ImageBitmap> } | null {
  const preview = usePreview(previews, file, "large");
  const ready = preview?.status === "ready" ? preview : null;
  const picture = usePicture(ready?.blob ?? null);

  return useMemo(() => {
    if (file === null || ready === null) return null;
    if (picture === null || panelId === null) return null;
    const item: ImagePoolItem = {
      id: PREVIEW_ID,
      filename: "",
      filePath: file.path,
      mime: file.mime,
      width: ready.width,
      height: ready.height,
      bitDepth: 8,
    };
    return {
      state: figureReducer(state, placeImages([item], panelId)),
      pictures: new Map(pictures).set(PREVIEW_ID, picture),
    };
  }, [file, ready, picture, panelId, state, pictures]);
}

/** The picture in `blob`, closed as soon as another one is asked for. */
function usePicture(blob: Blob | null): ImageBitmap | null {
  const [made, setMade] = useState<{ blob: Blob; bitmap: ImageBitmap } | null>(
    null,
  );
  useEffect(() => {
    if (blob === null) return;
    let bitmap: ImageBitmap | null = null;
    let isOver = false;
    createImageBitmap(blob).then(
      (decoded) => {
        if (isOver) {
          decoded.close();
          return;
        }
        bitmap = decoded;
        setMade({ blob, bitmap });
      },
      // Without it the panel is only highlighted.
      () => {},
    );
    return () => {
      isOver = true;
      bitmap?.close();
      setMade(null);
    };
  }, [blob]);
  // Never the one before: it is closed by now, and drawing that one throws.
  return made?.blob === blob ? (made?.bitmap ?? null) : null;
}
